// tests/e2e.mjs — Collaudo nel browser vero (Playwright + Chromium).
// Si esegue con: node tests/e2e.mjs
//
// Apre l'app come farebbe una persona, su un profilo pulito, e controlla le cose
// che i test di logica pura (tests/unit.mjs) non possono vedere:
//   1. ogni file elencato in ASSETS del service worker esiste davvero (niente 404:
//      un file mancante rompe l'installazione offline sul telefono);
//   2. ad app vuota (dalla 3.66 il codice non contiene dati) ogni schermata regge e
//      il benvenuto ripristina un backup: quello di PROVA, con dati inventati
//      (tests/fixture/backupProva.mjs);
//   3. il secondo avvio non duplica niente (migrazioni idempotenti);
//   4. ogni schermata registrata in app.js si apre senza errori;
//   5. dopo il primo avvio l'app riparte anche senza rete (service worker).
//
// Nessuna dipendenza da installare: usa la libreria 'playwright' e il Chromium già
// presenti nell'ambiente. Il server statico lo avvia lo script stesso. Le richieste
// verso internet (SheetJS da CDN) sono bloccate: il test non dipende dalla rete.

import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import { fileBackupProva, CONTI_PROVA, STRUMENTI_PROVA, DATORI_PROVA } from './fixture/backupProva.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = fileURLToPath(new URL('..', import.meta.url));

let falliti = 0, passati = 0;
const ok = (nome, cond, extra = '') => {
  if (cond) { passati++; console.log(`  ok   ${nome}`); }
  else { falliti++; console.log(`  FAIL ${nome}${extra ? ' — ' + extra : ''}`); }
};

// waitForFunction non aspetta le funzioni async: la promessa vale subito "vero". Questa si'.
const finche = async (p, fn, arg, ms = 15000) => {
  for (const fine = Date.now() + ms; Date.now() < fine; await new Promise(r => setTimeout(r, 80))) if (await p.evaluate(fn, arg)) return true;
  throw new Error('attesa scaduta: ' + String(fn).slice(0, 80));
};

// ── server statico minimo sulla radice del repository ─────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
};
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = normalize(join(ROOT, p));
  if (!file.startsWith(ROOT) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ── rotte e asset letti dai sorgenti: il test si aggiorna da solo ─────────────
const appJs = readFileSync(join(ROOT, 'js/app.js'), 'utf8');
const ROTTE = [...appJs.matchAll(/registerRoute\('([^']+)'/g)].map(m => m[1]);
const sw = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');
const ASSETS = [...sw.match(/const ASSETS = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);

// conta i record degli store principali direttamente in IndexedDB
const contaRecord = (page) => page.evaluate(() => new Promise((res, rej) => {
  const req = indexedDB.open('FinanzePersonaliDB');
  req.onerror = () => rej(req.error);
  req.onsuccess = () => {
    const db = req.result;
    const nomi = ['movimenti', 'conti', 'categorie', 'ricorrenti', 'stipendi', 'bollette',
      'consumiMensili', 'strumenti', 'natura', 'finanziamenti', 'mutuo', 'fisco']
      .filter(n => db.objectStoreNames.contains(n));
    const t = db.transaction(nomi);
    const out = {};
    for (const n of nomi) { const c = t.objectStore(n).count(); c.onsuccess = () => { out[n] = c.result; }; }
    t.oncomplete = () => { db.close(); res(out); };
    t.onerror = () => rej(t.error);
  };
}));

const attendiAvvio = async (page) => {
  await page.waitForSelector('#bottom-nav a', { timeout: 60000 });
  await page.waitForFunction(() => document.getElementById('app-root').children.length > 0, null, { timeout: 60000 });
};

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 }, locale: 'it-IT', timezoneId: 'Europe/Rome',
  serviceWorkers: 'allow',
});
// niente internet: solo il server locale risponde
await context.route(url => !url.href.startsWith(BASE), r => r.abort());

const page = await context.newPage();
const errori = [];
page.on('pageerror', e => errori.push(`pageerror: ${e.message}`));
page.on('console', m => {
  if (m.type() !== 'error') return;
  const t = m.text();
  if (/Failed to load resource|net::ERR_FAILED|ERR_INTERNET_DISCONNECTED/.test(t)) return; // CDN bloccato apposta
  errori.push(`console: ${t}`);
});
// toast mostrati all'utente (es. "Movimento non salvato. Riprova.")
const toastVisibili = () => page.evaluate(() =>
  [...document.querySelectorAll('.toast')].map(t => t.textContent.trim()).filter(Boolean));

// Apre ogni rotta registrata (con le varianti di parametri) e controlla: niente
// eccezioni, niente schermata vuota, niente NaN/undefined, niente scorrimento laterale.
const apriRotte = async (PARAMETRI = {}) => {
  for (const rotta of ROTTE) {
    const varianti = PARAMETRI[rotta] ?? [{}];
    if (!varianti.length) { console.log(`  --   ${rotta}: nessun dato per aprirla, saltata`); continue; }
    for (const params of varianti) {
      errori.length = 0;
      const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString();
      const hash = `#/${rotta}${q ? '?' + q : ''}`;
      // render atteso fino in fondo: un'eccezione nel componente arriva qui
      const esito = await page.evaluate(async (h) => {
        const { renderCurrent } = await import('./js/core/router.js');
        history.replaceState(null, '', h);
        try { await renderCurrent(); } catch (e) { return { errore: e && (e.stack || e.message || String(e)) }; }
        const root = document.getElementById('app-root');
        // 3.61: nessuna pagina deve scorrere di lato (su iPhone la pagina "balla")
        return { figli: root.children.length, testo: root.innerText,
          // sotto i 16px iOS ingrandisce la pagina appena si scrive (3.91)
          campi: [...document.querySelectorAll('input:not([type=checkbox]):not([type=file]),select,textarea')]
            .filter(c => parseFloat(getComputedStyle(c).fontSize) < 16).map(c => c.id || c.className),
          largo: document.documentElement.scrollWidth > window.innerWidth ? document.documentElement.scrollWidth : 0 };
      }, hash);
      await page.waitForTimeout(50);   // lascia sfogare eventuali errori asincroni
      const problemi = [...errori];
      if (esito.errore) problemi.unshift(esito.errore.split('\n').slice(0, 2).join(' '));
      else {
        if (!esito.figli && rotta !== 'paniere') problemi.push('schermata vuota');
        if (/\bNaN\b|\bundefined\b/.test(esito.testo)) problemi.push('testo con NaN/undefined');
        if (esito.campi.length) problemi.push(`campi sotto i 16px: ${esito.campi.join(', ')}`);
        if (esito.largo) problemi.push(`la pagina scorre di lato (${esito.largo}px su ${await page.evaluate(() => window.innerWidth)})`);
      }
      ok(hash, problemi.length === 0, problemi.join(' | '));
    }
  }
};

try {
  console.log('\nservice worker: ogni asset esiste');
  {
    const mancanti = [];
    for (const a of ASSETS) {
      const r = await page.request.get(new URL(a, BASE).href);
      if (r.status() !== 200) mancanti.push(`${a} (${r.status()})`);
    }
    ok(`${ASSETS.length} asset in ASSETS rispondono 200`, mancanti.length === 0, mancanti.join(', '));
  }

  console.log('\nprimo avvio: app vuota');
  {
    const t0 = Date.now();
    await page.goto(BASE);
    await attendiAvvio(page);
    ok(`l'app si avvia (${((Date.now() - t0) / 1000).toFixed(1)} s)`, true);
    const testo = await page.textContent('#app-root');
    ok('nessun messaggio "Errore all\'avvio"', !testo.includes("Errore all'avvio"), testo.slice(0, 200));
    const vuoto = await contaRecord(page);
    ok('nessun dato arriva col codice', !vuoto.movimenti && !vuoto.stipendi && !vuoto.bollette && !vuoto.consumiMensili && !vuoto.fisco,
      JSON.stringify(vuoto));
    ok('il benvenuto propone il ripristino', !!(await page.$('#benv-ripristina')));
    ok('nessun errore JavaScript al primo avvio', errori.length === 0, errori.join(' | '));
  }

  console.log('\napp vuota: ogni schermata si apre');
  await apriRotte();

  console.log('\nripristino dal benvenuto (backup di prova)');
  let primo;
  {
    errori.length = 0;
    await page.goto(BASE + '#/spese');
    await attendiAvvio(page);
    await page.setInputFiles('#benv-file', fileBackupProva());
    await page.waitForSelector('.hero-spese', { timeout: 30000 });
    ok('nessuna domanda di conferma ad app vuota', !(await page.$('#cf-si')));
    // al riavvio dopo il ripristino girano allineamenti e ricorrenze dei prestiti:
    // da qui in poi i conteggi devono restare fermi
    await page.reload();
    await attendiAvvio(page);
    primo = await contaRecord(page);
    ok('movimenti ripristinati', primo.movimenti > 500, `movimenti: ${primo.movimenti}`);
    ok('buste paga ripristinate', primo.stipendi > 0, `stipendi: ${primo.stipendi}`);
    ok('bollette ripristinate', primo.bollette > 0, `bollette: ${primo.bollette}`);
    ok('consumi mensili ripristinati', primo.consumiMensili > 0, `consumi: ${primo.consumiMensili}`);
    ok('conti ripristinati', primo.conti > 0, `conti: ${primo.conti}`);
    ok('730, CU e interventi ripristinati', primo.fisco > 0, `fisco: ${primo.fisco}`);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nsecondo avvio: niente doppioni');
  {
    errori.length = 0;
    await page.reload();
    await attendiAvvio(page);
    const secondo = await contaRecord(page);
    for (const [store, n] of Object.entries(primo)) {
      ok(`${store}: stesso numero di record (${n})`, secondo[store] === n, `prima ${n}, dopo ${secondo[store]}`);
    }
    ok('nessun errore JavaScript al secondo avvio', errori.length === 0, errori.join(' | '));
  }

  console.log('\nogni schermata si apre');
  {
    // Parametri presi dai dati veri, per le schermate di dettaglio che senza un id
    // mostrerebbero solo "non trovato".
    const campioni = await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const spesa = state.movimenti.find(m => m.tipo === 'spesa' && m.macro && m.cat);
      return {
        spesa: spesa && { id: spesa.id, macro: spesa.macro, cat: spesa.cat, mese: spesa.data.slice(0, 7) },
        stipendio: state.stipendi[0]?.id,
        bolletta: state.bollette[0]?.id,
        strumento: state.strumenti[0]?.id,
        contoInv: state.conti.find(c => c.tipo === 'investimenti')?.nome,
        paniere: state.panieri[0]?.id,
        ricorrente: state.ricorrenti[0]?.id,
      };
    });
    const s = campioni.spesa || {};
    const PARAMETRI = {
      drill: [{ macro: s.macro, mese: s.mese }, { macro: s.macro, cat: s.cat, mese: s.mese }],
      categorie: [{}, { macro: s.macro }, { macro: 'Investimenti' }],
      modifica: [{ id: s.id }, ...(campioni.ricorrente ? [{ ric: campioni.ricorrente }] : [])],
      'stipendio-dettaglio': [{ id: campioni.stipendio }],
      'stipendio-nuovo': [{}, { id: campioni.stipendio }],
      'bolletta-dettaglio': [{ id: campioni.bolletta }],
      'bolletta-nuova': [{}, { id: campioni.bolletta }],
      'dettaglio-investimento': [
        ...(campioni.contoInv ? [{ conto: campioni.contoInv }] : []),
        ...(campioni.strumento ? [{ strumento: campioni.strumento }] : []),
      ],
      paniere: campioni.paniere ? [{ id: campioni.paniere }] : [],
      analisi: [{}, { macro: s.macro }, { macro: s.macro, cat: s.cat }, { macro: s.macro, cat: s.cat, sub: 'Senza sottocategoria' }],
      movimenti: [{}, { periodo: 'anno' }],
      ricerca: [{}, { q: 'a' }],
      andamento: [{ voce: 'risparmio' }, { voce: 'desideri' }, { voce: 'emergenza' }, { voce: 'investito' }],
      'una-tantum': [{}, { anno: '2025' }],
      'fisco-dichiarazioni': [{}, { anno: '2022' }, { anno: '2025' }],
    };

    await apriRotte(PARAMETRI);
    const t = await toastVisibili();
    ok('nessun avviso di salvataggio fallito', !t.some(x => /non salvat|non riuscit|Riprova/i.test(x)), t.join(' | '));
  }

  console.log('\ngestione delle categorie (3.95)');
  {
    errori.length = 0;
    const st = (f, ...a) => page.evaluate(new Function('a', `return import('./js/core/store.js').then(({ state }) => (${f})(state, ...a))`), a);
    const premi = async (sel) => { await page.click(sel); await page.waitForTimeout(80); };
    const salva = async () => { await premi('#g-ok'); await page.waitForFunction(() => !document.querySelector('.sheet')); };
    await page.goto(BASE + '#/categorie');
    await premi('#nuova');
    await page.fill('#g-nome', 'Prova gruppo'); await salva();
    await page.waitForSelector('#piu-cat');
    ok('nuovo gruppo: si apre la sua pagina, vuota', /Nessuna categoria/.test(await page.innerText('#app-root')));
    await premi('#piu-cat');
    await page.fill('#g-nome', 'Uno'); await premi('#g-ok');
    ok('categoria di spesa: chiede bisogno o desiderio', !!(await page.$('.sheet')));
    await premi('[data-nat="B"]'); await salva();
    await premi('[data-piu-sub]');
    await page.fill('#g-nome', 'Piccola'); await salva();
    await premi('[data-sub="Piccola"]');
    await premi('[data-nat="D"]');
    const vista = () => page.$eval('#g-vista', e => e.innerHTML);
    const generica = await vista();
    await page.fill('#g-nome', 'Piccola pizza');
    ok('icona proposta dal nome mentre si scrive', await vista() !== generica);
    await page.fill('#g-nome', 'Piccola');
    await premi('#g-icona'); await premi('[data-icona="stella"]'); await salva();
    ok('sottocategoria con la sua eccezione', /Piccola\s*Desiderio/.test(await page.innerText('.catg')) && /Bisogno/.test(await page.innerText('.catg-riga')));
    await premi('#piu-cat');
    await page.fill('#g-nome', 'uno'); await premi('[data-nat="B"]'); await premi('#g-ok');
    ok('un nome gia\' presente non si aggiunge due volte', !!(await page.$('.sheet')) && await page.$$eval('.catg', e => e.length) === 1);
    await premi('.sheet-close');
    // un movimento e un paniere sulla categoria, poi la rinomina
    await page.evaluate(async () => {
      const { dbAdd } = await import('./js/core/db.js'), { refreshAll } = await import('./js/core/store.js');
      await dbAdd('movimenti', { id: 'prova-cat', data: '2026-01-10', annomese: '2026-01', tipo: 'spesa', imp: 5, conto: '', macro: 'Prova gruppo', cat: 'Uno', sub: 'Piccola', tag: [] });
      await dbAdd('panieri', { id: 'prova-pan', nome: 'Prova', voci: [{ macro: 'Prova gruppo', cat: 'Uno' }] });
      await dbAdd('suggerimenti', { chiave: 'prova-sug', desc: 'prova-sug', occorrenze: 1, classificazione: { macro: 'Prova gruppo', cat: 'Uno', sub: '' } });
      await refreshAll();
    });
    await premi('[data-cat]');
    await page.fill('#g-nome', 'Due'); await salva();
    const r = await st(`s => ({ m: s.movimenti.find(x => x.id === 'prova-cat').cat, p: s.panieri.find(x => x.id === 'prova-pan').voci[0].cat, g: s.suggerimenti.find(x => x.chiave === 'prova-sug').classificazione.cat, n: s.natura['Prova gruppo›Due'], e: s.natura['Prova gruppo›Due›Piccola'], i: s.categorie.find(c => c.cat === 'Due' && c.sub === 'Piccola').icona })`);
    ok('rinomina: seguono movimenti, panieri, suggerimenti, icona e bisogno/desiderio', r.m === 'Due' && r.p === 'Due' && r.g === 'Due' && r.n === 'B' && r.e === 'D' && r.i === 'stella', JSON.stringify(r));
    await premi('[data-cat]'); await premi('#g-elimina'); await premi('#g-lascia');
    await page.waitForFunction(() => !document.querySelector('.catg'));
    ok('eliminata l\'ultima categoria il gruppo resta', !!(await page.$('#piu-cat')) && await st(`s => s.categorie.some(c => c.macro === 'Prova gruppo')`));
    await premi('#mod-macro'); await premi('#g-elimina'); await premi('#g-lascia');
    await page.waitForSelector('#nuova');
    ok('eliminato il gruppo si torna alla griglia', !(await page.$('.cat-cell[data-macro="Prova gruppo"]')));
    await page.evaluate(async () => {
      const { dbDelete } = await import('./js/core/db.js'), { refreshAll, state } = await import('./js/core/store.js');
      await dbDelete('movimenti', 'prova-cat'); await dbDelete('panieri', 'prova-pan'); await dbDelete('suggerimenti', 'prova-sug');
      for (const k of Object.keys(state.natura)) if (k.startsWith('Prova gruppo')) await dbDelete('natura', k);
      await refreshAll();
    });
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\naspetto (3.96)');
  {
    errori.length = 0;
    const html = () => page.evaluate(() => ({ ...document.documentElement.dataset, bg: getComputedStyle(document.body).backgroundColor }));
    await page.goto(BASE + '#/aspetto');
    const prima = await html();
    ok('si parte dal tema Notte', prima.tema === 'notte' && prima.icone === 'uno' && prima.righe === 'comode', JSON.stringify(prima));
    const sfondi = new Set([prima.bg]);
    for (const t of ['rame', 'giorno']) {
      await page.click(`.tema[data-val="${t}"]`);
      await page.waitForSelector(`.tema.on[data-val="${t}"]`);
      sfondi.add((await html()).bg);
    }
    ok('ogni tema cambia davvero lo sfondo', sfondi.size === 3, [...sfondi].join(' '));
    await page.click('[data-scelta="icone"][data-val="gruppi"]');
    await page.waitForSelector('[data-val="gruppi"].on');
    const tinte = await page.$$eval('.mov svg.ig', e => e.map(x => getComputedStyle(x).color));
    ok('icone: un colore per gruppo', new Set(tinte).size === tinte.length, tinte.join(' '));
    const barra = () => page.$eval('.bottom-nav', e => getComputedStyle(e).backgroundColor + getComputedStyle(e).backgroundImage + getComputedStyle(e).backdropFilter);
    const vetro50 = await barra();
    await page.fill('#vetro', '100');
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--vetro') === '1' && localStorage.getItem('aspetto')?.includes('vetro=100'));
    ok('vetro: il cursore cambia la barra e si salva', await barra() !== vetro50 && await page.$eval('#vetro', e => e.value) === '100');
    await page.click('[data-scelta="righe"][data-val="compatte"]');
    await page.waitForSelector('[data-val="compatte"].on');
    ok('righe compatte ancora comode da toccare', await page.$eval('.mov', e => e.getBoundingClientRect().height) >= 44);
    // il tema c'e' gia' prima che parta l'app, e si ritrova nei dati (quindi nel backup)
    await page.evaluate(() => localStorage.removeItem('aspetto'));
    await page.reload();
    await page.waitForSelector('.tema.on[data-val="giorno"]');
    const dopo = await html();
    ok('la scelta sta nei dati, non solo nel telefono', dopo.tema === 'giorno' && dopo.righe === 'compatte' && await page.$eval('#vetro', e => e.value) === '100', JSON.stringify(dopo));
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.click('#tema-auto');
    await page.waitForFunction(() => document.documentElement.dataset.tema === 'notte');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(() => document.documentElement.dataset.tema === 'giorno');
    ok('automatico: segue il telefono', true);
    await page.click('.tema[data-val="notte"]');
    await page.waitForSelector('.tema.on[data-val="notte"]');
    await page.click('[data-val="uno"]'); await page.waitForSelector('[data-val="uno"].on');
    await page.click('[data-val="comode"]'); await page.waitForSelector('[data-val="comode"].on');
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nscelta della categoria: i nomi stanno nel riquadro (3.91)');
  {
    const fuori = await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { apriSelettoreCategoria } = await import('./js/components/shared.js');
      // nomi lunghi di prova, senza salvarli
      const vere = state.categorie;
      state.categorie = ['Elettrodomestici', 'Spese Condominiali', 'Abbigliamento', 'Assicurazioni'].map(m => ({ macro: m, cat: '', sub: '' }));
      apriSelettoreCategoria(() => {});
      const celle = [...document.querySelectorAll('.sheet .cat-cell')];
      const male = celle.filter(c => {
        const g = document.createRange(); g.selectNodeContents(c.querySelector('span'));
        const t = g.getBoundingClientRect(), b = c.getBoundingClientRect();
        return t.left < b.left || t.right > b.right || t.bottom > b.bottom - 4;
      }).map(c => c.textContent.trim());
      document.querySelector('.sheet-close').click();
      state.categorie = vere;
      return { n: celle.length, male };
    });
    ok('nessun nome esce dal riquadro', fuori.n >= 4 && !fuori.male.length, `${fuori.n} riquadri ${fuori.male.join(', ')}`);
  }

  console.log('\nbollette: modifiche e cancellazioni sopravvivono al riavvio');
  {
    errori.length = 0;
    const bollette = () => page.evaluate(async () => {
      const { dbAll } = await import('./js/core/db.js');
      return Object.fromEntries((await dbAll('bollette')).map(b => [b.id, b]));
    });
    const ids = await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { eliminaBolletta, salvaBolletta, bollettaById } = await import('./js/services/energiaService.js');
      const [campione, daCancellare] = state.bollette;
      await salvaBolletta({ ...bollettaById(campione.id), canone: null, totale: 999.99, origine: 'manuale' });
      await eliminaBolletta(daCancellare.id);
      return { campione: campione.id, cancellata: daCancellare.id, n: state.bollette.length };
    });
    await page.reload();
    await attendiAvvio(page);
    const b = await bollette();
    ok('la bolletta corretta a mano resta corretta', b[ids.campione]?.totale === 999.99, `totale ${b[ids.campione]?.totale}`);
    ok('la bolletta cancellata non ricompare', !b[ids.cancellata]);
    ok('numero di bollette giusto dopo il riavvio', Object.keys(b).length === ids.n, `${Object.keys(b).length} su ${ids.n}`);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\ngestione dei tag: rinomina, unione ed eliminazione arrivano sui movimenti');
  {
    errori.length = 0;
    // preparazione: 3 spese col tag "Sicilia", una di queste anche "mare", una ricorrenza "Sicilia"
    const ids = await page.evaluate(async () => {
      const { state, refreshAll } = await import('./js/core/store.js');
      const { applicaTagBulk } = await import('./js/services/movimentiService.js');
      const { dbAdd } = await import('./js/core/db.js');
      const scelti = state.movimenti.filter(m => m.tipo === 'spesa').slice(0, 3).map(m => m.id);
      await applicaTagBulk(scelti, 'Sicilia');
      await applicaTagBulk([scelti[0]], 'mare');
      const r = state.ricorrenti[0];
      if (r) { await dbAdd('ricorrenti', { ...r, tag: ['Sicilia'] }); await refreshAll(); }
      return { scelti, ric: r ? r.id : null };
    });
    const leggi = () => page.evaluate(async (ids) => {
      const { dbAll } = await import('./js/core/db.js');
      const movs = await dbAll('movimenti');
      const ric = (await dbAll('ricorrenti')).find(r => r.id === ids.ric);
      return {
        tagDi: Object.fromEntries(movs.filter(m => ids.scelti.includes(m.id)).map(m => [m.id, m.tag])),
        nMov: movs.length,
        tutti: [...new Set(movs.flatMap(m => m.tag || []))],
        ric: ric ? ric.tag : null,
      };
    }, ids);
    const nPrima = (await leggi()).nMov;
    // dalla 3.72 i tag si gestiscono da Analisi › Tag (Altro › Tag porta li')
    const vaiTag = async () => {
      await page.goto(BASE + '#/impostazioni');
      await attendiAvvio(page);
      await page.click('#gestisci-tag');
      await page.waitForSelector('[data-tsceglie]');
    };
    const apriTag = async (nome) => {
      await page.locator(`[data-tsceglie="${nome}"]`).first().click();
      await page.waitForSelector('#tag-gestisci');
      await page.click('#tag-gestisci');
      await page.waitForSelector('.sheet');
    };

    await vaiTag();
    ok('Altro › Tag apre Analisi › Tag', await page.evaluate(() => !!document.querySelector('.barra-schede [data-t="tag"].on')));
    // Analisi › Confronta (3.81): tre modi, righe per categoria, niente NaN e niente scorrimento di lato
    for (const modo of ['anni', '12mesi', 'mese']) {
      await page.click('.barra-schede [data-t="confronta"]');
      await page.click(`#cf-modo [data-m="${modo}"]`);
      const st = await page.evaluate(() => ({ righe: document.querySelectorAll('.cf-riga').length, txt: document.querySelector('#analisi-body').innerText,
        lato: document.documentElement.scrollWidth > window.innerWidth + 1 }));
      ok(`Analisi › Confronta (${modo}) si apre con le categorie`, st.righe > 0 && !/NaN|undefined/.test(st.txt) && !st.lato, `${st.righe} righe`);
    }
    await page.click('#cf-modo [data-m="anni"]');
    ok('Confronta: riepilogo con entrate, spese e resto', /Entrate[\s\S]*Spese[\s\S]*Resta/.test(await page.innerText('.cf-tot')));
    await page.click('#cf-tipo [data-m="entrata"]');
    const cfe = await page.evaluate(() => ({ righe: document.querySelectorAll('.cf-riga').length, mesi: document.querySelectorAll('#cf-mesi .escol').length,
      txt: document.querySelector('#analisi-body').innerText, det: document.querySelector('#cf-mesi .ebar-detail').innerText }));
    ok('Confronta: ci sono anche le entrate, col grafico dei mesi', cfe.righe > 0 && cfe.mesi > 0 && cfe.det && /Stipendio/.test(cfe.txt) && !/NaN|undefined/.test(cfe.txt), JSON.stringify(cfe).slice(0, 200));
    await page.click('#cf-tipo [data-m="spesa"]');
    // 3.99: fino a quattro anni, a 320px la tabella deve starci
    for (let i = 0; i < 6; i++) {
      const spento = page.locator('#cf-anni button:not(.on)');
      if (await spento.count()) await spento.last().click();
    }
    await page.setViewportSize({ width: 320, height: 700 });
    const cf4 = await page.evaluate(() => ({ on: document.querySelectorAll('#cf-anni .on').length, tutti: document.querySelectorAll('#cf-anni button').length,
      barre: document.querySelector('.cf-riga').querySelectorAll('.cf-lato').length, mesi: !!document.querySelector('#cf-mesi'), txt: document.querySelector('#analisi-body').innerText,
      esce: [...document.querySelectorAll('.cf-t > *')].filter(e => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().top - e.parentElement.getBoundingClientRect().top > 16 || e.getBoundingClientRect().height > 30).map(e => e.textContent) }));
    ok('Confronta: quattro anni al massimo, una barra per anno, senza il grafico dei mesi', cf4.on === Math.min(4, cf4.tutti) && cf4.barre === cf4.on && (cf4.on === 2 || !cf4.mesi) && !/NaN|undefined/.test(cf4.txt), JSON.stringify({ ...cf4, txt: '' }));
    ok('Confronta: i numeri della tabella non escono dalle colonne a 320px', cf4.esce.length === 0, cf4.esce.join(' | '));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('.cf-riga');
    await page.waitForSelector('.sheet');
    ok('Confronta: toccando una categoria si vedono i suoi movimenti', (await page.locator('.sheet .mov').count()) > 0);
    await page.keyboard.press('Escape').catch(() => {});
    await page.evaluate(() => document.querySelectorAll('.sheet-backdrop, .sheet-bg, .overlay').forEach(e => e.click()));
    await vaiTag();
    const riga = await page.locator('[data-tsceglie="Sicilia"]').first().innerText();
    ok('l\'elenco dei tag mostra movimenti e speso', /3 mov/.test(riga) && /€/.test(riga), riga.replace(/\n/g, ' '));

    // rinomina
    await apriTag('Sicilia');
    await page.fill('#t-nome', 'Sicilia 2025');
    await page.click('#t-rinomina');
    await page.waitForSelector('[data-tsceglie="Sicilia 2025"]');
    await page.reload();
    await attendiAvvio(page);
    let s = await leggi();
    ok('rinomina: tutti i movimenti hanno il nome nuovo', ids.scelti.every(id => s.tagDi[id].includes('Sicilia 2025')));
    ok('rinomina: il nome vecchio non e\' rimasto da nessuna parte', !s.tutti.includes('Sicilia'));
    // la prima ricorrenza e' quella della rata del mutuo, ricostruita a ogni avvio:
    // fino alla 3.48 il riavvio le azzerava i tag
    ok('rinomina: anche la ricorrenza (e quindi i movimenti futuri), anche dopo un riavvio', !ids.ric || JSON.stringify(s.ric) === '["Sicilia 2025"]', JSON.stringify(s.ric));

    // unione: "mare" dentro "Sicilia 2025"
    await vaiTag();
    await apriTag('mare');
    await page.fill('#t-nome', 'Sicilia 2025');
    await page.click('#t-rinomina');
    await page.click('#cf-si');   // "esiste gia': unire?"
    await page.waitForFunction(() => !document.querySelector('[data-tsceglie="mare"]'));
    s = await leggi();
    ok('unione: il movimento che li aveva entrambi ne tiene uno solo', JSON.stringify(s.tagDi[ids.scelti[0]]) === '["Sicilia 2025"]', JSON.stringify(s.tagDi[ids.scelti[0]]));

    // eliminazione
    await apriTag('Sicilia 2025');
    await page.click('#t-elimina');
    await page.click('#cf-si');
    await page.waitForFunction(() => !document.querySelector('[data-tsceglie="Sicilia 2025"]'));
    s = await leggi();
    ok('eliminazione: il tag sparisce dai movimenti', ids.scelti.every(id => !(s.tagDi[id] || []).length) && !s.tutti.includes('Sicilia 2025'));
    ok('eliminazione: i movimenti restano tutti', s.nMov === nPrima, `${nPrima} -> ${s.nMov}`);
    ok('eliminazione: tolto anche dalla ricorrenza', !ids.ric || JSON.stringify(s.ric) === '[]');

    // "una tantum" e' protetto
    await page.evaluate(async (id) => {
      const { applicaTagBulk } = await import('./js/services/movimentiService.js');
      await applicaTagBulk([id], 'una tantum');
    }, ids.scelti[1]);
    await vaiTag();
    await apriTag('una tantum');
    ok('"una tantum" non ha il campo per rinominarlo', !(await page.$('#t-nome')) && !!(await page.$('#t-elimina')));
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nfondo pensione: il conto del fondo nel patrimonio e i versamenti volontari');
  {
    errori.length = 0;
    const leggi = () => page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const P = await import('./js/services/patrimonioService.js');
      const { saldoStimato } = await import('./js/services/contiService.js');
      const F = await import('./js/services/fondoPensioneService.js');
      const c = state.conti.find(x => x.nome === 'Fondo pensione');
      const serie = P.serieStoricoPatrimonio().punti;
      return {
        fondo: !!(c && c.fondoPensione), valore: c ? saldoStimato(c) : 0, netto: P.patrimonioNetto(),
        liquido: P.patrimonioLiquido(), primo: serie[0].valore, buste: F.contributiBusteFino(),
      };
    });
    const prima = await leggi();
    // come l'utente: crea il conto "Fondo pensione" fra gli investimenti
    await page.evaluate(async () => {
      const { saveConto } = await import('./js/services/contiService.js');
      await saveConto({ nome: 'Fondo pensione', tipo: 'investimenti', saldo_iniziale: 0, data_saldo: '2026-12-01' });
    });
    await page.reload();
    await attendiAvvio(page);
    const dopo = await leggi();
    ok('al riavvio il conto Fondo pensione diventa il fondo', dopo.fondo);
    ok('vale i contributi di tutte le buste', dopo.valore === dopo.buste && dopo.buste > 5000, `${dopo.valore}`);
    ok('il patrimonio netto sale di quei contributi', Math.round(dopo.netto - prima.netto) === Math.round(dopo.buste), `${prima.netto} -> ${dopo.netto}`);
    ok('il patrimonio liquido non cambia', Math.round(dopo.liquido) === Math.round(prima.liquido));
    ok('lo storico parte quasi dove partiva (all\'inizio il fondo era appena nato)', Math.abs(dopo.primo - prima.primo) < 1000, `${prima.primo} -> ${dopo.primo}`);

    // il primo versamento volontario
    await page.evaluate(async () => {
      const { saveMovimento } = await import('./js/services/movimentiService.js');
      const { todayISO } = await import('./js/core/utils.js');
      await saveMovimento({ tipo: 'trasferimento', conto: 'Conto Corrente', contoDest: 'Fondo pensione', imp: 1000, data: todayISO(), desc: 'Versamento volontario fondo' });
    });
    await page.reload();
    await attendiAvvio(page);
    const vers = await leggi();
    ok('il volontario si aggiunge al conto del fondo', Math.round(vers.valore - dopo.valore) === 1000, `${dopo.valore} -> ${vers.valore}`);
    ok('...e il patrimonio netto non cambia (e\' un trasferimento)', Math.round(vers.netto) === Math.round(dopo.netto));

    await page.goto(BASE + '#/stipendi-fondo');
    await page.waitForSelector('#vai-deduzione');
    const pagina = await page.evaluate(() => document.getElementById('app-root').innerText);
    ok('pagina Fondo pensione: c\'e\' la voce "Versamenti volontari"', /Versamenti volontari/.test(pagina));
    ok('pagina Fondo pensione: nessuna barra della deduzione (vive solo in Deduzione)', !(await page.locator('.dedtrack').count()));
    await page.click('#vai-deduzione');
    await page.waitForSelector('#ded2-body .net-card');
    const ded = await page.locator('#ded2-body .net-card').innerText();
    ok('la deduzione dell\'anno somma il volontario', /1\.?000,00\s*€ volontari/i.test(ded), ded.replace(/\n/g, ' '));
    ok('e ricorda di indicarli nel 730', /730/.test(ded));

    await page.goto(BASE + '#/investimenti');
    await page.waitForSelector('[data-fondo-buste]');
    ok('in Investimenti il fondo mostra i contributi dalle buste', true);

    // saveConto (es. modifica dal Patrimonio) non deve cancellare il segno di fondo
    await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { saveConto } = await import('./js/services/contiService.js');
      await saveConto({ ...state.conti.find(x => x.nome === 'Fondo pensione'), note: 'modificato' });
    });
    await page.reload();
    await attendiAvvio(page);
    ok('salvare il conto non toglie il segno di fondo pensione', (await leggi()).fondo);

    // l'utente lo scollega dalla scheda del conto: resta scollegato anche dopo un riavvio
    await page.goto(BASE + '#/conti');
    await page.waitForSelector('.conto-riga[data-conto]');
    await page.locator('.conto-riga[data-conto]', { hasText: 'Fondo pensione' }).first().click();
    await page.waitForSelector('#gc-fondo');
    await page.click('#gc-fondo');
    await page.waitForFunction(() => !document.querySelector('.sheet'));
    await page.reload();
    await attendiAvvio(page);
    const scollegato = await leggi();
    ok('scollegato dalla scheda, resta scollegato al riavvio', !scollegato.fondo && Math.round(scollegato.valore) === 1000, `${scollegato.valore}`);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\ninvestimenti: dal nome allo strumento, categoria ricavata, archivio');
  {
    errori.length = 0;
    await page.goto(BASE + '#/spese');
    await page.reload();
    await attendiAvvio(page);
    const info = await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const fid = state.strumenti.find(x => x.nome === 'PAC Fondi');
      const movFid = state.movimenti.filter(m => m.strumentoId === fid?.id);
      return {
        senzaTip: state.strumenti.filter(x => !x.tipologia).map(x => x.nome),
        fid: fid?.tipologia, catFid: [...new Set(movFid.map(m => m.cat))],
        invSenzaCat: state.movimenti.filter(m => m.strumentoId && !m.cat).length,
        catInv: [...new Set(state.categorie.filter(c => c.macro === 'Investimenti').map(c => c.cat))],
      };
    });
    ok('ogni strumento ha la sua tipologia', !info.senzaTip.length, info.senzaTip.join(', '));
    ok('il PAC in fondi e\' un Fondo', info.fid === 'Fondi');
    ok('i suoi versamenti storici sono Investimenti › Fondi', JSON.stringify(info.catFid) === '["Fondi"]', JSON.stringify(info.catFid));
    ok('nessun versamento senza categoria', info.invSenzaCat === 0, `${info.invSenzaCat}`);
    ok('l\'elenco Categorie non ha piu\' "Azioni/ETF"', !info.catInv.includes('Azioni/ETF'), JSON.stringify(info.catInv));

    // regressione: dopo il ripristino di un backup di prima della 3.51 gli strumenti
    // arrivano senza tipologia; un flag "fatto" li lasciava cosi' per sempre
    await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { dbBulkPut } = await import('./js/core/db.js');
      await dbBulkPut('strumenti', state.strumenti.map(({ tipologia, ...s }) => s));
      const movs = state.movimenti.filter(m => m.strumentoId).map(m => ({ ...m, cat: '', sub: '' }));
      await dbBulkPut('movimenti', movs);
    });
    await page.reload();
    await attendiAvvio(page);
    const dopoRipr = await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      return { senzaTip: state.strumenti.filter(x => !x.tipologia).length, senzaCat: state.movimenti.filter(m => m.strumentoId && !m.cat).length };
    });
    ok('dopo un ripristino di backup vecchio le tipologie tornano da sole', dopoRipr.senzaTip === 0 && dopoRipr.senzaCat === 0, JSON.stringify(dopoRipr));

    // come l'utente: scrive il nome del versamento e basta
    await page.goto(BASE + '#/nuovo');
    await page.waitForSelector('#fld-desc');
    await page.fill('#fld-desc', 'Versamento PAC Fon');
    await page.waitForSelector('.sugg-item');
    const sugg = await page.locator('.sugg-item').first().innerText();
    ok('il suggerimento dice dove vanno i soldi', sugg.includes(`→ ${CONTI_PROVA.banca} · ${STRUMENTI_PROVA.fondi}`), sugg.replace(/\n/g, ' '));
    await page.fill('#fld-desc', `Versamento ${STRUMENTI_PROVA.fondi}`);
    await page.locator('#fld-desc').blur();
    await page.waitForSelector('#pick-strumento', { timeout: 3000 }).catch(() => {});
    const campo = async (sel) => ((await page.$(sel)) ? (await page.locator(sel).innerText()) : '');
    ok('scritto il nome, si compila da solo il conto di partenza', (await campo('#pick-conto')).includes(CONTI_PROVA.corrente), await campo('#pick-conto'));
    ok('...la destinazione', (await campo('#pick-conto-dest')).trim() === CONTI_PROVA.banca, await campo('#pick-conto-dest'));
    ok('...e lo strumento con la sua tipologia', (await campo('#pick-strumento')).includes(`${STRUMENTI_PROVA.fondi} · Fondi`), await campo('#pick-strumento'));
    await page.click('#pick-imp');
    for (const k of ['5', '0', '0', 'ok']) await page.click(`.numpad button[data-k="${k}"]`);
    await page.click('#salva');
    await page.waitForFunction(() => !location.hash.startsWith('#/nuovo'));
    const nuovo = await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { todayISO } = await import('./js/core/utils.js');
      const m = state.movimenti.filter(x => x.desc === 'Versamento PAC Fondi' && x.data === todayISO() && x.origine === 'utente').pop();
      const s = m && state.strumenti.find(x => x.id === m.strumentoId);
      return m ? { tipo: m.tipo, imp: m.imp, dest: m.contoDest, strumento: s?.nome, cat: `${m.macro} › ${m.cat} › ${m.sub}` } : null;
    });
    ok('salvato come trasferimento da 500 € sul conto investimenti', nuovo && nuovo.tipo === 'trasferimento' && nuovo.imp === 500 && nuovo.dest === CONTI_PROVA.banca, JSON.stringify(nuovo));
    ok('nello strumento giusto, gia\' classificato', nuovo && nuovo.strumento === STRUMENTI_PROVA.fondi && nuovo.cat === `Investimenti › Fondi › ${STRUMENTI_PROVA.fondi}`, JSON.stringify(nuovo));

    // pagina Investimenti: ripartizione, righe singole, archivio
    await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { impostaChiuso } = await import('./js/services/strumentiService.js');
      await impostaChiuso(state.strumenti.find(x => x.nome === 'PAC ETF World').id, true);
    });
    await page.goto(BASE + '#/investimenti');
    await page.waitForSelector('.net-card');
    const inv = await page.evaluate(() => {
      const root = document.getElementById('app-root');
      const arch = root.querySelector('details.archivio-inv');
      const fuori = [...root.querySelectorAll('[data-strumento]')].filter(e => !e.closest('details')).map(e => e.innerText);
      return {
        ripart: /Come sono investiti/i.test(root.innerText), testo: location.hash + ' | ' + root.innerText.slice(0, 160).replace(/\n/g, ' '),
        archivio: arch ? arch.textContent : '', archivioAperto: arch ? arch.open : null,
        etfFuori: fuori.some(t => /PAC ETF World/.test(t)),
        exSezione: [...root.querySelectorAll('.section-lbl')].some(e => /^Exchange/.test(e.innerText)),
        exRiga: fuori.some(t => /^Exchange\n/.test(t)),
      };
    });
    ok('Investimenti mostra come sono ripartiti i soldi', inv.ripart, inv.testo);
    ok('lo strumento chiuso sta nell\'Archivio, chiuso', /PAC ETF World/.test(inv.archivio) && inv.archivioAperto === false && !inv.etfFuori,
      JSON.stringify({ a: inv.archivio.slice(0, 120), aperto: inv.archivioAperto, fuori: inv.etfFuori }));
    ok('un conto con un solo strumento e\' una riga sola', !inv.exSezione && inv.exRiga, JSON.stringify({ sez: inv.exSezione, riga: inv.exRiga }));
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\npatrimonio: toccando un conto si scrive il valore di oggi');
  {
    errori.length = 0;
    await page.goto(BASE + '#/patrimonio');
    await page.waitForSelector('.gruppo-head[data-gruppo="liquidita"]');
    const riga = () => page.locator('.conto-riga[data-conto]', { hasText: CONTI_PROVA.corrente }).first();
    if (!(await riga().isVisible())) await page.click('.gruppo-head[data-gruppo="liquidita"]');
    await riga().click();
    await page.waitForSelector('#c-saldo');
    const etichetta = await page.locator('label[for="c-saldo"]').innerText();
    ok('la scheda chiede il valore di oggi, non il saldo iniziale', /Valore di oggi/.test(etichetta) && !(await page.$('#c-data')), etichetta);
    await page.fill('#c-saldo', '1234,56');
    ok('nessuna riga di differenza coi movimenti (3.53)', !(await page.$('#c-diff')));
    await page.click('#c-ok');
    await page.waitForFunction(() => !document.querySelector('.sheet'));
    await page.reload();
    await attendiAvvio(page);
    const saldo = () => page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { saldoStimato } = await import('./js/services/contiService.js');
      return saldoStimato(state.conti.find(c => c.nome === 'Conto Corrente'));
    });
    ok('dopo il riavvio il conto vale esattamente quanto scritto', (await saldo()) === 1234.56, `${await saldo()}`);
    await page.evaluate(async () => {
      const { saveMovimento } = await import('./js/services/movimentiService.js');
      const { todayISO } = await import('./js/core/utils.js');
      await saveMovimento({ tipo: 'spesa', macro: 'Casa', cat: 'Utenze', conto: 'Conto Corrente', imp: 34.56, data: todayISO(), desc: 'Prova' });
    });
    ok('e poi continua ad aggiornarsi coi movimenti', (await saldo()) === 1200, `${await saldo()}`);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\ninvestimenti: si gestiscono solo dagli strumenti');
  {
    errori.length = 0;
    await page.goto(BASE + '#/categorie');
    await page.click('.cat-cell[data-macro="Investimenti"]');
    await page.waitForSelector('[data-vai-investimenti]');
    ok('Categorie: Investimenti e\' di sola lettura', !(await page.$('#mod-macro, #piu-cat, [data-cat], [data-piu-sub]')));
    await page.click('[data-vai-investimenti]');
    await page.waitForFunction(() => location.hash.startsWith('#/investimenti'));
    ok('...e porta alla pagina Investimenti', true);
    await page.goto(BASE + '#/nuovo');
    await page.waitForSelector('#pick-cat');
    await page.click('#pick-cat');
    await page.waitForSelector('.cat-cell[data-tipo="macro"]');
    const macro = await page.$$eval('.cat-cell[data-tipo="macro"]', els => els.map(e => e.dataset.val));
    ok('il selettore di categoria delle spese non offre Investimenti', !macro.includes('Investimenti') && macro.length > 3, macro.join(', '));
    await page.click('.sheet-close');   // chiude il selettore: resterebbe sopra le pagine successive
    // dalla pagina Investimenti, il nome di un conto con piu' righe porta al suo grafico
    // (il conto ricollegato come fondo pensione: buste + volontari = un gruppo con titolo)
    await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { impostaFondoPensione } = await import('./js/services/fondoPensioneService.js');
      await impostaFondoPensione(state.conti.find(c => c.nome === 'Fondo pensione').id, true);
    });
    await page.goto(BASE + '#/investimenti');
    await page.waitForSelector('[data-conto-titolo]');
    const nomeConto = 'Fondo pensione';
    await page.click('[data-conto-titolo="Fondo pensione"]');
    await page.waitForFunction(() => location.hash.startsWith('#/dettaglio-investimento'));
    await page.waitForSelector('.spark-title');
    ok('in Investimenti il nome del conto apre il suo grafico del versato', /Andamento versato nel tempo/i.test(await page.locator('.spark-title').first().innerText()), nomeConto);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nversione 4.0');
  {
    errori.length = 0;
    // ripristino interrotto da un record rotto: i dati di prima restano tutti
    const atomico = await page.evaluate(async () => {
      const db = await import('./js/core/db.js');
      const n = async () => [(await db.dbAll('movimenti')).length, (await db.dbAll('conti')).length].join();
      const prima = await n(); let errore = false;
      try { await db.dbSostituisci({ movimenti: [{ id: 'solo' }], conti: [{ senzaId: 1 }] }); } catch { errore = true; }
      return { errore, prima, dopo: await n() };
    });
    ok('ripristino fallito a meta\': non cambia niente', atomico.errore && atomico.prima === atomico.dopo && !atomico.prima.startsWith('0'), JSON.stringify(atomico));
    await page.goto(BASE + '#/mutuo');
    await page.click('#toggle-piano');
    ok('piano del mutuo: si apre sulla prossima rata', await page.evaluate(() => {
      const r = document.querySelector('[data-dapagare]'), b = r.parentElement.getBoundingClientRect(), q = r.getBoundingClientRect();
      return r.parentElement.scrollTop > 0 && q.top >= b.top && q.bottom <= b.bottom;
    }));
    const dett = (s) => page.locator(`${s} .ebar-detail`).innerText();
    await page.goto(BASE + '#/bilancio');
    await page.waitForSelector('.kpi-chart [data-anno="2024"]');
    await page.click('.kpi-chart [data-anno="2024"]');
    ok('Bilancio: toccando un anno il dettaglio sta sotto al grafico', /^2024 · /.test(await dett('.card')), await dett('.card'));
    await page.goto(BASE + '#/bisogni');
    await page.waitForSelector('#bis-mesi .escol');
    const primaT = await page.locator('#bis-mesi .ed-title').innerText();
    await page.click('#bis-mesi .escol');
    ok('Bisogni: il mese toccato si legge sotto al grafico', await page.locator('#bis-mesi .ed-title').innerText() !== primaT && await page.locator('#bis-mesi .griglia i').count() > 2);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nstipendi: la tredicesima e\' una busta a parte');
  {
    errori.length = 0;
    await page.goto(BASE + '#/stipendi-storico');
    await page.waitForSelector('#app-root .eboll-nm');
    ok('storico buste: un anno aperto, gli altri chiusi (4.0)', await page.evaluate(() => document.querySelectorAll('.mese-head.on').length === 1 && document.querySelectorAll('.mese-head').length > 3));
    for (const t of await page.$$('.mese-head:not(.on)')) await t.click();
    const nomi = await page.evaluate(() => [...document.querySelectorAll('.eboll-nm')].map(e => e.innerText.trim()));
    ok('nello storico le tredicesime 2022-2025 sono buste loro', ['2022', '2023', '2024', '2025'].every(a => nomi.includes('Tredicesima ' + a)), nomi.filter(n => /Tredicesima/.test(n)).join(', '));

    // dal modulo: prima la tredicesima di dicembre 2026, poi la busta di dicembre
    // (se il backup di prova le ha gia', si tolgono: qui si prova l'inserimento)
    await page.evaluate(async () => {
      const { dbAll, dbDelete } = await import('./js/core/db.js');
      for (const b of await dbAll('stipendi')) if (b.anno === 2026 && b.mese === 12) await dbDelete('stipendi', b.id);
      await (await import('./js/core/store.js')).refreshAll();   // a fine dicembre c'e' gia': senza, l'app chiede se sostituirla
    });
    const salva = async ({ tredicesima, netto }) => {
      await page.goto(BASE + '#/stipendio-nuovo');
      await page.waitForSelector('#f-13sep');
      await page.selectOption('#f-mese', '12');
      await page.selectOption('#f-anno', '2026');
      await page.fill('#f-datore', DATORI_PROVA[1]);
      if (tredicesima) { await page.check('#f-13sep'); await page.waitForFunction(() => !document.querySelector('#f-13')); }
      await page.fill('[data-k="netto"]', netto);
      await page.fill('[data-k="trattenute"]', '1000');
      await page.click('#f-salva');
      // attenzione: anche '#/stipendio-nuovo' comincia con '#/stipendi'
      await page.waitForFunction(() => !location.hash.startsWith('#/stipendio-nuovo'));
    };
    await salva({ tredicesima: true, netto: '2000' });
    await salva({ tredicesima: false, netto: '2500' });
    const dic = await page.evaluate(async () => {
      const { dbAll } = await import('./js/core/db.js');
      return (await dbAll('stipendi')).filter(b => b.anno === 2026 && b.mese === 12).map(b => ({ id: b.id, tipo: b.tipo || null, netto: b.netto }));
    });
    ok('dicembre e tredicesima convivono, nessuna sovrascrive l\'altra', dic.length === 2 && dic.some(b => b.id === `2026-12-${DATORI_PROVA[1]}-13` && b.tipo === 'tredicesima' && b.netto === 2000) && dic.some(b => b.id === `2026-12-${DATORI_PROVA[1]}` && b.netto === 2500), JSON.stringify(dic));
    ok('nessuna domanda "esiste gia\'" fra le due', !(await page.$('#cf-si')));
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\ntestata (4.5, 4.6): le pagine della barra non hanno la riga del titolo');
  {
    errori.length = 0;
    const alto = async (h) => { await page.goto(BASE + h); await page.waitForSelector('.barra-schede'); await page.waitForTimeout(150); return page.evaluate(() => ({ y: document.querySelector('.barra-schede').getBoundingClientRect().top, t: document.querySelector('#view-title').offsetHeight > 0 })); };
    for (const h of ['#/spese', '#/analisi', '#/movimenti']) { const a = await alto(h); ok(`${h}: le schede sono in cima, senza titolo`, a.y === 0 && !a.t, JSON.stringify(a)); }
    for (const h of ['#/patrimonio', '#/ricorrenti', '#/impostazioni']) {
      await page.goto(BASE + h); await page.waitForFunction(h => document.body.dataset.rotta === h && document.querySelector('#app-root').children.length, h);
      const y = await page.evaluate(() => ({ y: document.querySelector('#app-root > *').getBoundingClientRect().top, t: document.querySelector('#view-title').offsetHeight }));
      ok(`${h}: il contenuto parte in cima, senza titolo`, y.y < 40 && y.t === 0, JSON.stringify(y));
    }
    await page.goto(BASE + '#/patrimonio'); await page.waitForSelector('#btn-filtro-pat');
    const netto = () => page.$eval('.net-card .big', e => e.textContent);
    const prima = await netto();
    await page.click('#btn-filtro-pat');
    await page.click('.net-filtro-riga');
    const cambia = (uguale) => page.waitForFunction(([p, u]) => (document.querySelector('.net-card .big').textContent === p) === u, [prima, uguale], { timeout: 3000 }).then(() => true, () => false);
    ok('Patrimonio: il filtro si apre dalla card e cambia il totale', await cambia(false) && await page.$eval('#btn-filtro-pat', b => b.classList.contains('on')));
    await page.click('.net-filtro-riga');
    const tornato = await cambia(true);
    await page.click('#btn-filtro-pat');
    ok('...e si richiude col totale di prima', tornato && !(await page.$eval('#btn-filtro-pat', b => b.classList.contains('on'))));
    await alto('#/movimenti');
    const pos = await page.evaluate(() => { window.scrollTo(0, 400); const r = s => document.querySelector(s).getBoundingClientRect(); return { l: r('#btn-search'), s: r('#attiva-sel'), b: r('.barra-schede').bottom, m: r('.mov-sticky').top, w: innerWidth }; });
    ok('lente e Seleziona sono speculari', Math.abs(pos.l.left - (pos.w - pos.s.right)) < 1 && Math.abs(pos.l.top - pos.s.top) < 1, JSON.stringify(pos));
    ok('scorrendo, il mese resta attaccato alle schede', Math.abs(pos.b - pos.m) < 1, JSON.stringify(pos));
    await page.click('#btn-search');
    await page.waitForSelector('[data-filtro]');
    ok('la lente apre Cerca, che ha la sua testata', await page.$eval('#view-title', e => e.offsetHeight > 0));
    const sotto = await alto('#/analisi?macro=Casa');
    ok('una categoria in Analisi tiene titolo e indietro', sotto.y === 50 && sotto.t, JSON.stringify(sotto));
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\ndito sulle righe (4.8): il menu si apre solo tenendo premuto da fermi (4.9)');
  {
    errori.length = 0;
    await page.goto(BASE + '#/movimenti?periodo=anno'); await page.waitForSelector('.mov-wrap .mov');
    // passi del dito: [dx, dy, ms di attesa]; poi si alza
    const dito = (passi, fine = 'touchend') => page.evaluate(async ([passi, fine]) => {
      const el = document.querySelector('.mov-wrap .mov');
      const ev = (t, x, y) => { const o = new Touch({ identifier: 1, target: el, clientX: 200 + x, clientY: 300 + y }); el.dispatchEvent(new TouchEvent(t, { bubbles: true, touches: /end|cancel/.test(t) ? [] : [o], changedTouches: [o] })); };
      const su = () => document.querySelector('.mov-wrap').getBoundingClientRect().top, y0 = su();
      ev('touchstart', 0, 0);
      for (const [x, y, ms] of passi) { if (x || y) ev('touchmove', x, y); await new Promise(r => setTimeout(r, ms)); }
      const spostata = el.style.transform;
      ev(fine, 0, 0);
      document.querySelector('.menu-bg')?.click();   // il clic che segue il dito alzato non lo chiude
      return { sel: !!document.querySelector('.menu-bg'), salto: Math.abs(su() - y0), spostata };
    }, [passi, fine]);
    await page.waitForTimeout(300);
    // regressione: scorrendo in verticale la pressione lunga scattava da sola dopo mezzo secondo
    ok('scorrendo in verticale non si apre', !(await dito([[0, 14, 40], [2, 40, 700]])).sel);
    const diag = await dito([[-14, 14, 20], [-90, 90, 20]]);
    ok('in diagonale la riga non si sposta verso Elimina', !diag.sel && !diag.spostata, JSON.stringify(diag));
    ok('la pagina scorre mentre si tiene il dito: non si apre', !(await page.evaluate(() => { setTimeout(() => window.dispatchEvent(new Event('scroll')), 200); return true; }) && await dito([[0, 0, 750]])).sel);
    await page.waitForTimeout(300);
    const p = await dito([[3, 3, 750]]);
    ok('dito fermo: si apre e resta aperto', p.sel, JSON.stringify(p));
    ok('...e la lista non si sposta', p.salto < 1.5, String(p.salto));
    await page.waitForTimeout(450);   // finche' dura la protezione, i clic senza dito si ignorano
    await page.mouse.click(380, 5);
    ok('toccando fuori si chiude senza fare nulla', !(await page.$('.menu-bg')) && !(await page.$('.sel-toolbar')));

    // una spesa di prova con la sola categoria: aggiungere la sottocategoria dev'essere un tocco
    const id = await page.evaluate(async () => {
      const { state, refreshAll } = await import('./js/core/store.js');
      const { dbBulkPut } = await import('./js/core/db.js');
      const { todayISO } = await import('./js/core/utils.js');
      const { saveMovimento } = await import('./js/services/movimentiService.js');
      await dbBulkPut('categorie', [{ id: 'cp1', macro: 'Prova', cat: 'Uno', sub: 'Alfa' }, { id: 'cp2', macro: 'Prova', cat: 'Uno', sub: 'Beta' }, { id: 'cp3', macro: 'Prova', cat: 'Due', sub: '' }]);
      await refreshAll();
      await saveMovimento({ id: 'mov-prova-49', tipo: 'spesa', imp: 12.5, data: todayISO(), macro: 'Prova', cat: 'Uno', conto: state.conti[0].nome, desc: 'Prova menu' });
      await refreshAll();
      return 'mov-prova-49';
    });
    const leggi = (x = id) => page.evaluate(async (x) => (await import('./js/core/store.js')).state.movimenti.find(m => m.id === x), x);
    const aspetta = (f) => finche(page, async ([id, f]) => { const m = (await import('./js/core/store.js')).state.movimenti.find(m => m.id === id); return new Function('m', 'return ' + f)(m); }, [id, f]);
    const menu = async (voce) => {
      const riga = page.locator(`[data-mov="${id}"]`);
      await riga.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
      await riga.click({ delay: 650 }); await page.waitForTimeout(450);
      if (voce) await page.locator('.menu-tocco button', { hasText: voce }).click();
    };
    await page.goto(BASE + '#/movimenti?periodo=mese'); await page.waitForSelector(`[data-mov="${id}"]`);
    await menu();
    const box = await page.evaluate(() => { const r = document.querySelector('.menu-tocco').getBoundingClientRect(); return { ok: r.top >= 0 && r.bottom <= innerHeight, voci: [...document.querySelectorAll('.menu-tocco button')].map(b => b.innerText.trim()).join() }; });
    ok('il menu sta nello schermo con tutte le voci', box.ok && box.voci === 'Modifica,Categoria,Duplica,Una tantum,Seleziona,Elimina', JSON.stringify(box));
    await page.locator('.menu-tocco button', { hasText: 'Categoria' }).click();
    // regressione: la scelta ripartiva sempre da zero, dalla macrocategoria
    ok('la scelta parte dalla categoria di adesso', await page.$$eval('.sheet .cat-cell', e => e.map(c => c.dataset.tipo + c.dataset.val).join()) === 'subAlfa,subBeta');
    await page.click('.cat-cell[data-val="Beta"]'); await aspetta("m.sub === 'Beta'");
    const m1 = await leggi();
    ok('la sottocategoria si aggiunge con un tocco', m1.macro === 'Prova' && m1.cat === 'Uno' && m1.imp === 12.5);
    await menu('Una tantum'); await aspetta("m.tag.includes('una tantum')");
    ok('una tantum si segna dal menu', true);

    await menu('Modifica'); await page.waitForSelector('#pick-cat'); await page.click('#pick-cat');
    ok('anche dalla modifica: sottocategoria gia\' in vista', await page.$eval('.cat-cell.sel', e => e.dataset.val) === 'Beta');
    await page.click('[data-livello="cat"]'); await page.click('.cat-cell[data-val="Uno"]');
    ok('ripassando dalla stessa categoria non si perde', await page.$eval('.cat-cell.sel', e => e.dataset.val) === 'Beta');
    await page.click('.cat-cell[data-val="Beta"]'); await page.click('#conferma-cat');
    ok('ritoccandola si toglie', (await page.locator('#pick-cat').innerText()) === 'Prova › Uno');
    await page.evaluate(() => history.back()); await page.waitForSelector(`[data-mov="${id}"]`);

    const nMov = () => page.evaluate(async () => (await import('./js/core/store.js')).state.movimenti.length), n0 = await nMov();
    await menu('Duplica'); await page.waitForSelector('#salva');
    ok('duplica: modulo compilato, niente ancora salvato', /12,5/.test(await page.locator('#pick-imp').innerText()) && await nMov() === n0 && !(await page.$('#del-mov')));
    await page.click('#salva'); await page.waitForSelector(`[data-mov="${id}"]`);
    ok('...salvando se ne aggiunge una e si torna alla lista', await nMov() === n0 + 1 && (await page.evaluate(() => location.hash)).startsWith('#/movimenti'));
    await menu('Elimina'); await page.click('#cf-si'); await page.waitForSelector(`[data-mov="${id}"]`, { state: 'detached' });
    ok('elimina: con conferma, solo quella', await nMov() === n0);
    await page.evaluate(async () => {   // via i dati di prova
      const { state, refreshAll } = await import('./js/core/store.js'); const { dbDelete } = await import('./js/core/db.js');
      for (const m of state.movimenti.filter(m => m.desc === 'Prova menu')) await dbDelete('movimenti', m.id);
      for (const c of ['cp1', 'cp2', 'cp3']) await dbDelete('categorie', c);
      await refreshAll();
    });

    await page.goto(BASE + '#/movimenti?periodo=anno'); await page.waitForSelector('.mov-wrap .mov');
    await page.locator('.mov-wrap .mov').first().click({ delay: 650 }); await page.waitForTimeout(450);
    await page.locator('.menu-tocco button', { hasText: 'Seleziona' }).click();
    ok('seleziona: parte con quella riga scelta', await page.$$eval('.mov.sel', e => e.length) === 1);
    await page.locator('.mov-wrap .mov').nth(1).click();
    ok('un altro tocco aggiunge la seconda riga', await page.$$eval('.mov.sel', e => e.length) === 2);
    await page.click('#sel-esci');
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nmodifica in blocco (4.7)');
  {
    errori.length = 0;
    await page.goto(BASE + '#/movimenti?periodo=anno'); await page.waitForSelector('#attiva-sel');
    await page.click('#attiva-sel');
    const ids = await page.$$eval('.mov.tipo-spesa[data-mov]', e => e.slice(0, 2).map(x => x.dataset.mov));
    for (const id of ids) await page.click(`[data-mov="${id}"]`);
    const leggi = () => page.evaluate(async (ids) => { const { state } = await import('./js/core/store.js'); return ids.map(id => state.movimenti.find(m => m.id === id)); }, ids);
    const originali = await leggi();
    await page.click('#sel-modifica');
    ok('la scheda dice quante e i valori di adesso', (await page.textContent('.sheet h3')) === '2 operazioni' && (await page.$$eval('.mm-val', e => e.every(x => x.textContent.trim()))));
    await page.click('#mm-desc'); await page.fill('#mm-testo', 'Prova in blocco'); await page.click('#mm-ok');
    await page.waitForSelector('#mm-fatto');
    ok('si resta nella scheda, col valore nuovo', (await page.textContent('#mm-desc .mm-val')) === 'Prova in blocco' && (await leggi()).every(m => m.desc === 'Prova in blocco'));
    await page.click('#mm-tipo'); await page.click('.sheet [data-val="trasferimento"]');
    const conto = await page.$eval('.sheet-bg:last-child [data-val]', b => b.dataset.val);
    ok('trasferimento: chiede l\'altro conto prima di salvare', (await leggi()).every(m => m.tipo === 'spesa') && conto !== originali[0].conto, conto);
    await page.click('.sheet-bg:last-child [data-val]');
    await page.waitForFunction(() => document.querySelectorAll('.sheet-bg').length === 1 && document.querySelector('#mm-tipo .mm-val').textContent === 'Trasferimento');
    ok('...e lo salva', (await leggi()).every(m => m.tipo === 'trasferimento' && m.contoDest === conto));
    await page.click('#mm-fatto');
    ok('Fatto chiude ed esce dalla selezione', !(await page.$('.sheet')) && !(await page.$('.sel-toolbar')));
    await page.evaluate(async (o) => { const { dbBulkPut } = await import('./js/core/db.js'); await dbBulkPut('movimenti', o); await (await import('./js/core/store.js')).refreshAll(); }, originali);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\ncerca: i filtri (4.4)');
  {
    errori.length = 0;
    await page.goto(BASE + '#/ricerca');
    await page.waitForSelector('[data-filtro="categoria"]');
    const righe = () => page.$$eval('#ris [data-mov]', e => e.map(x => x.dataset.mov));
    const acceso = (id) => page.$eval(`[data-filtro="${id}"]`, b => (b.parentElement.classList.contains('on') ? b.textContent.trim() : ''));
    const tutte = (ids, campi) => page.evaluate(async ([ids, campi]) => {
      const { state } = await import('./js/core/store.js');
      return ids.length > 0 && ids.every(id => { const m = state.movimenti.find(x => x.id === id); return Object.entries(campi).every(([k, v]) => m[k] === v); });
    }, [ids, campi]);
    await page.click('[data-filtro="categoria"]');
    await page.click('.sheet [data-val="Casa"]');
    ok('scelto il gruppo la scheda passa alle categorie e conta', /^Vedi [\d.]+ moviment/.test(await page.textContent('#f-vedi')));
    ok('...e sotto i risultati sono gia\' filtrati', await tutte(await righe(), { macro: 'Casa' }));
    const cat = await page.$eval('.sheet .cat-cell', e => e.dataset.val);
    await page.click(`.sheet .cat-cell[data-val="${cat}"]`);
    await page.click('#f-vedi');
    ok('il bottone mostra il filtro scelto', await acceso('categoria') === cat && await tutte(await righe(), { macro: 'Casa', cat }), await acceso('categoria'));
    await page.click('[data-filtro="tipo"]');
    await page.click('.sheet [data-val="spesa"]');
    ok('una scelta secca chiude la scheda', !(await page.$('.sheet')) && await acceso('tipo') === 'Spese');
    await page.click('[data-filtro="periodo"]');
    await page.click('.sheet .anni .chip:nth-child(2)');
    ok('periodo: l\'anno si legge sul bottone', /^20\d\d$/.test(await acceso('periodo')), await acceso('periodo'));
    await page.click('[data-via="categoria"]');
    ok('la ✕ toglie solo quel filtro', await acceso('categoria') === '' && await acceso('tipo') === 'Spese');
    await page.click('#ris [data-mov]');
    await page.waitForSelector('#btn-annulla', { state: 'visible' });
    await page.waitForFunction(() => document.body.dataset.rotta.startsWith('#/modifica'));
    await page.click('#btn-annulla');
    await page.waitForSelector('[data-filtro="tipo"]');
    ok('tornando da una modifica i filtri restano', await acceso('tipo') === 'Spese' && /^20/.test(await acceso('periodo')));
    await page.click('#f-reset');
    ok('Azzera li toglie tutti', !(await page.$('.filtro.on')) && !(await righe()).length);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nuso col dito (3.84): indietro in Analisi, schede che si chiudono, anno per mesi');
  {
    errori.length = 0;
    const rotta = (h) => page.waitForFunction((h) => (document.body.dataset.rotta || '') === h, h);
    const vai = async (h) => { await page.evaluate((h) => { location.hash = h; }, h); await rotta(h); };
    // Regressione (3.98): la sottocategoria apriva la ricerca, senza grafico
    const ramo = await page.evaluate(() => import('./js/core/store.js').then(({ state }) => { const m = state.movimenti.find(x => x.tipo === 'spesa' && x.sub && x.data <= new Date().toISOString()); return m && { macro: m.macro, cat: m.cat, anno: m.data.slice(0, 4) }; }));
    await vai('#/analisi?macro=' + encodeURIComponent(ramo.macro) + '&cat=' + encodeURIComponent(ramo.cat));
    await page.click(`[data-anno-bar="${ramo.anno}"]`);
    await page.click('.catrow [data-drill]');
    await page.waitForFunction(() => /[?&]sub=/.test(location.hash));
    await page.waitForSelector('#analisi-body [data-mov]', { timeout: 3000 }).catch(() => {});   // l'indirizzo cambia prima del disegno
    ok('Analisi: anche la sottocategoria ha il grafico degli anni e i suoi movimenti',
      (await page.locator('.yc-bars .yb').count()) > 0 && (await page.locator('#analisi-body [data-mov]').count()) > 0);
    await vai('#/analisi');
    await page.click('.cat-cell[data-macro="Casa"]');
    await rotta('#/analisi?macro=Casa');
    const drill = await page.evaluate(() => ({ t: document.getElementById('view-title').textContent, b: getComputedStyle(document.getElementById('btn-back')).display }));
    ok('dentro una categoria: titolo col nome e indietro visibile', drill.t === 'Casa' && drill.b !== 'none', JSON.stringify(drill));
    await page.click('#btn-back'); await rotta('#/analisi');
    ok("l'indietro risale alle categorie", true);

    await vai('#/investimenti');
    await page.click('#btn-add');
    await page.waitForSelector('.sheet');
    await page.evaluate(() => { location.hash = '#/patrimonio'; }); await rotta('#/patrimonio');
    ok('cambiando pagina la scheda aperta si chiude', !(await page.$('.sheet')));
    await vai('#/investimenti');
    const sposta = page.locator('#app-root button', { hasText: 'Sposta' }).first();
    await sposta.click(); await page.waitForSelector('#op-tolto');
    ok('Sposta: importo vuoto, il totale solo come suggerimento', await page.$eval('#op-tolto', e => e.value === '' && e.placeholder.startsWith('tutto')));
    await page.click('.sheet-close');

    await vai('#/movimenti?periodo=anno');
    const anno = () => page.evaluate(() => ({ mesi: document.querySelectorAll('.mese-head').length, aperti: document.querySelectorAll('.mese-head.on').length, righe: document.querySelectorAll('[data-mov]').length }));
    const a0 = await anno();
    ok('anno diviso per mesi, uno solo aperto', new Date().getMonth() === 0 || (a0.mesi > 1 && a0.aperti === 1 && a0.righe > 0), JSON.stringify(a0));
    if (a0.mesi > 1) {
      await page.locator('.mese-head:not(.on)').first().click();
      const a1 = await anno();
      ok('toccando un mese chiuso compaiono le sue righe', a1.aperti === 2 && a1.righe > a0.righe, JSON.stringify(a1));
      await page.click('#attiva-sel');
      ok('la selezione conserva i mesi aperti', (await anno()).aperti === 2);
      await page.click('.sel-esci');
    }
    const piu = {};
    for (const h of ['#/spese', '#/movimenti', '#/mutuo', '#/categorie', '#/analisi', '#/impostazioni']) {
      await vai(h); piu[h.slice(2)] = await page.$eval('#btn-add', e => e.style.display !== 'none');
    }
    ok('il + solo dove si aggiunge qualcosa', piu.spese && piu.movimenti && !piu.mutuo && !piu.categorie && !piu.analisi && !piu.impostazioni, JSON.stringify(piu));
    await vai('#/movimenti?periodo=mese');
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nanalisi: la card Andamento e il dettaglio di ogni voce');
  {
    errori.length = 0;
    await page.goto(BASE + '#/analisi');
    await page.waitForSelector('.kpi-card [data-kpi]');
    const card = await page.evaluate(() => ({
      voci: [...document.querySelectorAll('.kpi-card [data-kpi]')].map(e => e.dataset.kpi),
      titolo: document.querySelector('.kpi-head b').textContent,
      sintesi: !!document.querySelector('.sintesi-card'),
      dopoIcone: !!document.querySelector('.cat-grid ~ .kpi-card'),
    }));
    ok('quattro voci, anno in corso, sotto le categorie', card.voci.join() === 'risparmio,desideri,emergenza,investito'
      && card.titolo === 'Andamento ' + new Date().getFullYear() && card.dopoIcone, JSON.stringify(card));
    ok('le vecchie card Bilancio/Desideri non ci sono più', !card.sintesi);
    await page.click('.kpi-card [data-kpi="desideri"]');
    await page.waitForFunction(() => location.hash.startsWith('#/andamento'));
    await page.waitForSelector('.kpi-tab');
    const righe = await page.$$eval('.kpi-tab tr', r => r.length);
    ok('il dettaglio ha lo storico di tutti gli anni', righe > 3, String(righe));
    await page.click('#kpi-link');
    await page.waitForFunction(() => location.hash.startsWith('#/bisogni'));
    ok('dal dettaglio dei desideri si arriva a Bisogni (il tetto)', true);
    await page.goBack(); await page.waitForFunction(() => location.hash.startsWith('#/andamento'));
    await page.click('#btn-back');
    await page.waitForFunction(() => location.hash.startsWith('#/analisi'));
    ok('indietro torna ad Analisi', true);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nnavigazione: indietro con etichetta, swipe dal bordo, schede che ricordano');
  {
    errori.length = 0;
    // aspetta che la pagina sia DISEGNATA (l'hash cambia prima dell'evento hashchange)
    const aspetta = (h, esatto = false) => page.waitForFunction(([h, esatto]) => {
      const r = document.body.dataset.rotta || '';
      return esatto ? r === h : r.startsWith(h);
    }, [h, esatto]);
    const etichetta = () => page.evaluate(() => {
      const b = document.getElementById('btn-back');
      return b.style.display === 'none' ? null : b.querySelector('.back-lbl').textContent;
    });
    const attivo = () => page.$eval('.bottom-nav a.active', a => a.dataset.route).catch(() => null);
    const swipeBordo = () => page.evaluate(() => {
      const el = document.getElementById('app-root');
      const t = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 400 });
      el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t(8)], changedTouches: [t(8)] }));
      el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t(200)] }));
    });

    // aperta a freddo su una sottopagina (link diretto, app riaperta): l'indietro
    // porta comunque alla pagina madre
    await page.goto(BASE + '#/stipendi-fondo');
    await attendiAvvio(page);
    await page.reload(); await attendiAvvio(page);
    ok('a freddo: la sottopagina dice dove torna', await etichetta() === 'Stipendi', String(await etichetta()));
    ok('a freddo: la scheda evidenziata è quella giusta', await attivo() === 'impostazioni', String(await attivo()));
    await page.click('#btn-back');
    await aspetta('#/stipendi');
    ok('a freddo: indietro porta alla madre, non resta bloccato', true);
    await page.click('#btn-back');
    await aspetta('#/impostazioni');
    ok('...e poi alla radice della scheda', true);

    // percorso in Analisi, etichetta col titolo vero
    await page.click('.bottom-nav a[data-route="analisi"]');
    await page.waitForSelector('.kpi-card [data-kpi]');
    await page.click('.kpi-card [data-kpi="desideri"]');
    await page.waitForSelector('.kpi-tab');
    ok('il dettaglio mostra "‹ Analisi"', await etichetta() === 'Analisi', String(await etichetta()));
    await page.click('#kpi-link');
    await aspetta('#/bisogni');
    const tit = await page.$eval('#btn-back .back-lbl', e => e.textContent);
    ok('Bisogni dice di tornare alla voce da cui si viene', tit.length > 0 && tit !== 'Analisi', tit);

    // cambio scheda e ritorno: Analisi si ritrova su Bisogni
    await page.click('.bottom-nav a[data-route="spese"]');
    await aspetta('#/spese');
    await page.click('.bottom-nav a[data-route="analisi"]');
    await aspetta('#/bisogni');
    ok('tornando su Analisi la si ritrova dove era', true);
    await page.click('#btn-back');
    await aspetta('#/andamento');
    ok('...e l\'indietro resta dentro Analisi (non salta a Spese)', true);

    // swipe dal bordo sinistro
    await swipeBordo();
    await aspetta('#/analisi', true);
    ok('swipe dal bordo sinistro = indietro', true);

    // togliendo uno stile vecchio se n'erano andati anche quelli dei bottoni (4.2): i test non lo vedevano
    await page.goto(BASE + '#/nuovo'); await aspetta('#/nuovo');
    ok('ogni bottone ha il suo stile, non quello grezzo del browser', await page.evaluate(() =>
      [...document.querySelectorAll('button')].filter(b => b.offsetWidth && getComputedStyle(b).borderStyle.includes('outset')).length) === 0);
    await page.goto(BASE + '#/analisi'); await aspetta('#/analisi', true);
    // righe trasparenti (4.3): il rosso di "Elimina" si vede solo trascinando la riga
    await page.goto(BASE + '#/movimenti?periodo=anno'); await aspetta('#/movimenti');
    if (!(await page.$('.mov-wrap'))) await page.click('.mese-head');
    const rosso = await page.$eval('.mov-wrap', w => {
      const m = w.querySelector('.mov'), v = () => getComputedStyle(w.querySelector('.del-bg')).visibility, r = [v()];
      m.style.transform = 'translateX(-40px)'; r.push(v()); m.style.transform = ''; return r.join();
    });
    ok('"Elimina" si vede solo trascinando la riga', rosso === 'hidden,visible', rosso);
    await page.goto(BASE + '#/analisi'); await aspetta('#/analisi', true);
    // tornando indietro si riparte dal punto in cui si era (4.2)
    const vp = page.viewportSize();   // schermo basso: senza titolo Analisi sta quasi tutta in vista (4.5)
    await page.setViewportSize({ ...vp, height: 560 });
    await page.evaluate(() => window.scrollTo(0, 120));
    const y0 = await page.evaluate(() => window.scrollY);
    await page.evaluate(() => document.querySelector('.kpi-card [data-kpi="desideri"]').click());
    await aspetta('#/andamento');
    ok('una pagina nuova parte dall\'alto', await page.evaluate(() => window.scrollY) === 0);
    await page.click('#btn-back');
    await aspetta('#/analisi', true);
    await page.waitForFunction(y => Math.abs(window.scrollY - y) < 3, y0).catch(() => {});
    ok('indietro riporta al punto in cui si era', y0 > 50 && Math.abs(await page.evaluate(() => window.scrollY) - y0) < 3, `${y0}`);
    await page.setViewportSize(vp);
    // due cambi di pagina attaccati: vince l'ultimo, senza pagine a meta'
    await page.evaluate(() => { location.hash = '#/bilancio'; location.hash = '#/bisogni'; });
    await aspetta('#/bisogni');
    ok('due cambi di fila: resta l\'ultima pagina', await page.$eval('#view-title', e => e.textContent) === 'Bisogni e desideri');
    await page.goto(BASE + '#/analisi'); await aspetta('#/analisi', true);

    // tocco sulla scheda attiva da una sottopagina → radice
    await page.click('.kpi-card [data-kpi="risparmio"]');
    await page.waitForSelector('.kpi-tab');
    await page.click('.bottom-nav a[data-route="analisi"]');
    await aspetta('#/analisi', true);
    ok('tocco sulla scheda attiva riporta alla sua radice', true);

    // regressione: lo swipe "su di livello" del drill (agganciato al contenitore
    // dell'app, che sopravvive ai cambi di pagina) scattava anche sulle pagine dopo
    await page.goto(BASE + '#/drill?macro=Casa&periodo=anno&mese=2025-01'); await aspetta('#/drill');
    await page.click('.bottom-nav a[data-route="ricorrenti"]'); await aspetta('#/ricorrenti', true);
    await page.evaluate(() => {
      const el = document.getElementById('app-root');
      const t = (x) => new Touch({ identifier: 2, target: el, clientX: x, clientY: 400 });
      el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t(120)], changedTouches: [t(120)] }));
      el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t(320)] }));
    });
    await page.waitForTimeout(300);
    ok('lo swipe del drill non sopravvive al cambio di pagina', await page.evaluate(() => location.hash) === '#/ricorrenti', await page.evaluate(() => location.hash));

    // Movimenti filtrati da Spese: si torna indietro a Spese
    await page.goto(BASE + '#/spese'); await attendiAvvio(page);
    const pr = await page.$('[data-macro-mov]');
    if (pr) {
      await pr.click();
      await aspetta('#/movimenti?');
      ok('Movimenti filtrati mostrano "‹ Spese"', await etichetta() === 'Spese', String(await etichetta()));
      await page.click('#btn-back');
      await aspetta('#/spese');
      ok('...e ci tornano', true);
    }
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nuna tantum: interruttore nel movimento, pagina per vederle e toglierle');
  {
    errori.length = 0;
    const aspettaR = (h) => page.waitForFunction((h) => (document.body.dataset.rotta || '').startsWith(h), h);
    await page.goto(BASE + '#/analisi'); await aspettaR('#/analisi');
    ok('la card Andamento ha la riga Una tantum', !!(await page.$('.kpi-card [data-una-tantum]')));
    await page.click('.kpi-card [data-una-tantum]'); await aspettaR('#/una-tantum');
    ok('la pagina dice "‹ Analisi"', await page.$eval('#btn-back .back-lbl', e => e.textContent) === 'Analisi');
    // l'interruttore "Una tantum" della modifica: si accende su un movimento qualsiasi,
    // senza soglia, e la pagina lo mostra; da lì si toglie
    await page.goto(BASE + '#/movimenti'); await aspettaR('#/movimenti');
    const scelto = await page.$eval('.mov.tipo-spesa[data-mov]', e => e.dataset.mov);
    await page.click(`.mov[data-mov="${scelto}"]`); await aspettaR('#/modifica');
    ok('la modifica di una spesa ha l\'interruttore Una tantum', !!(await page.$('#fld-ut')));
    const prima = await page.$eval('#fld-ut', e => e.checked);
    await page.click('.ut-frow');
    ok('toccandolo si accende', await page.$eval('#fld-ut', e => e.checked) === !prima);
    await page.click('#salva');
    await page.waitForFunction(() => !(document.body.dataset.rotta || '').startsWith('#/modifica'));
    const dataMov = await page.evaluate(async (id) => {
      const { state } = await import('./js/core/store.js');
      const m = state.movimenti.find(x => x.id === id);
      return { data: m.data, tag: m.tag || [] };
    }, scelto);
    ok('salvato col tag "una tantum"', dataMov.tag.some(t => t.toLowerCase() === 'una tantum') === !prima, JSON.stringify(dataMov.tag));
    await page.goto(BASE + '#/una-tantum?anno=' + dataMov.data.slice(0, 4)); await aspettaR('#/una-tantum');
    if (!prima) {
      ok('la pagina Una tantum lo mostra fra le segnate', !!(await page.$(`[data-togli="${scelto}"]`)));
      await page.click(`[data-togli="${scelto}"]`);
      await page.waitForSelector('#cf-si'); await page.click('#cf-si');
      await page.waitForFunction((id) => !document.querySelector(`[data-togli="${id}"]`), scelto);
      ok('"Togli" lo toglie', true);
    }
    // toccando un movimento si apre la sua modifica
    const riga = await page.$('.ut-row .mov');
    if (riga) {
      await riga.click(); await aspettaR('#/modifica');
      ok('toccando un movimento si apre la modifica', true);
    }
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nprestazioni e promemoria (3.61)');
  {
    errori.length = 0;
    await page.goto(BASE + '#/spese'); await attendiAvvio(page);
    const stato = await page.evaluate(() => ({
      xlsx: !!window.XLSX,
      script: [...document.scripts].some(s => /xlsx/.test(s.src)),
      storico: performance.getEntriesByType('resource').some(r => /data\/storico\.js/.test(r.name)),
    }));
    ok('la libreria Excel non si carica all\'avvio', !stato.xlsx && !stato.script, JSON.stringify(stato));
    ok('nessun file di dati scaricato col codice', !stato.storico, JSON.stringify(stato));
    const avviso = await page.$('#avviso-backup');
    ok('senza backup esportato la pagina Spese lo ricorda', !!avviso);
    if (avviso) {
      await avviso.click();
      await page.waitForFunction(() => (document.body.dataset.rotta || '') === '#/impostazioni');
      ok('...e il promemoria porta a Impostazioni', true);
    }
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nobiettivi KPI regolabili (3.63)');
  {
    errori.length = 0;
    await page.goto(BASE + '#/andamento?voce=risparmio'); await attendiAvvio(page);
    await page.click('#kpi-obiettivo');
    await page.fill('#ob-val', '25');
    await page.click('#ob-ok');
    await page.waitForFunction(() => /≥ 25%/.test(document.querySelector('#kpi-obiettivo')?.textContent || ''));
    await page.reload(); await attendiAvvio(page);
    const dopo = await page.textContent('#kpi-obiettivo');
    ok("l'obiettivo del risparmio si cambia dalla pagina e resta dopo il riavvio", /≥ 25%/.test(dopo), dopo);
    await page.click('#kpi-obiettivo');
    await page.click('#ob-togli');
    await page.waitForFunction(() => /≥ 20%/.test(document.querySelector('#kpi-obiettivo')?.textContent || ''));
    ok('"Ripristina" torna al 20%', true);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nfunziona offline');
  {
    await page.goto(BASE + '#/spese');
    await attendiAvvio(page);
    const attivo = await page.evaluate(async () => {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise(r => setTimeout(() => r(null), 20000)),
      ]);
      return !!(reg && reg.active);
    });
    ok('service worker attivo', attivo);
    if (attivo) {
      errori.length = 0;
      await context.setOffline(true);
      await page.reload();
      await attendiAvvio(page);
      const testo = await page.textContent('#app-root');
      ok("l'app riparte senza rete", !testo.includes("Errore all'avvio"), testo.slice(0, 200));
      ok('nessun errore JavaScript offline', errori.length === 0, errori.join(' | '));
      await context.setOffline(false);
    }
  }
  // regressione (4.10): due versioni a pochi minuti di distanza si mescolavano nella cache e l'app
  // restava bianca. Server come GitHub Pages (file validi 10 minuti) e una versione prima finta.
  console.log('\naggiornamenti ravvicinati: mai file di due versioni insieme (4.10)');
  {
    let versione = 'prima', giu = '';
    const vecchia = {
      '/service-worker.js': t => t.replace(/finanze-v[\d.]+/, 'finanze-v0.1.0'),
      '/js/core/version.js': t => t.replace(/'[\d.]+'/, "'0.1'"),
      '/js/core/gesti.js': t => t.replaceAll('ditoAncoraGiu', 'altroNome'),
      '/js/components/menuRiga.js': t => t.replaceAll('ditoAncoraGiu', 'altroNome'),
    };
    const pages = createServer((req, res) => {
      let p = new URL(req.url, 'http://x').pathname; if (p === '/') p = '/index.html';
      const file = normalize(join(ROOT, p));
      if (p === giu || !file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
      let corpo = readFileSync(file);
      if (versione === 'prima' && vecchia[p]) corpo = vecchia[p](corpo.toString());
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }); res.end(corpo);
    });
    await new Promise(r => pages.listen(0, '127.0.0.1', r));
    const URL2 = `http://127.0.0.1:${pages.address().port}/`;
    const ctx = await browser.newContext({ timezoneId: 'Europe/Rome' }), p = await ctx.newPage();
    const parte = () => p.waitForSelector('#benv-ripristina', { timeout: 15000 }).then(() => true, () => false);
    const cacheE = (v) => finche(p, async (v) => { const k = await caches.keys(); return k.length > 0 && k.every(x => x.startsWith(v)) && (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated'; }, v).then(() => true, () => false);
    const aggiorna = () => p.evaluate(async () => { const r = await navigator.serviceWorker.ready; await r.update().catch(() => {}); while (r.installing || r.waiting || r.active?.state === 'activating') await new Promise(f => setTimeout(f, 50)); });
    const inCache = (f) => p.evaluate(async (f) => (await (await caches.match(new URL(f, location).href)).text()), f);
    await p.goto(URL2); await parte();
    ok('versione prima installata', await cacheE('finanze-v0.1.0'));
    versione = 'adesso'; giu = '/js/core/gesti.js';
    await aggiorna();
    ok('manca un file: resta la versione di prima, intera', (await inCache('js/core/version.js')).includes("'0.1'") && await cacheE('finanze-v0.1.0'));
    giu = '';
    await aggiorna();
    ok('aggiornata: tutti i file sono quelli nuovi', await cacheE('finanze-v' + sw.match(/finanze-v([\d.]+)/)[1]) && (await inCache('js/core/gesti.js')).includes('ditoAncoraGiu'));
    await p.goto(URL2); ok('...e l\'app parte', await parte());
    // cache rotta comunque: si ripara da sola
    await p.evaluate(async () => { const c = await caches.open((await caches.keys()).find(k => !k.endsWith('-cdn'))); await c.put('./js/core/gesti.js', new Response('export const altroNome = 1;', { headers: { 'Content-Type': 'text/javascript' } })); });
    await p.goto(URL2); ok('file rotto nella cache: l\'app si ripara e parte', await parte());
    await ctx.close(); pages.close();
  }
  console.log('\npagina Spese: grafico del ritmo del mese');
  {
    // Data fissata e movimenti successivi tolti: la pagina com'era quel giorno.
    const apriAl = async (data) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'it-IT', timezoneId: 'Europe/Rome', serviceWorkers: 'block' });
      await ctx.route(url => !url.href.startsWith(BASE), r => r.abort());
      const p = await ctx.newPage();
      const err = [];
      p.on('pageerror', e => err.push(e.message));
      await p.clock.setFixedTime(new Date(`${data}T10:00:00`));
      await p.goto(BASE);
      await attendiAvvio(p);
      await p.setInputFiles('#benv-file', fileBackupProva(data));
      await p.waitForSelector('.hero-spese', { timeout: 30000 });
      return { p, ctx, err };
    };
    const euro = (t) => Number((t || '').replace(/[^\d,]/g, '').replace(',', '.'));

    const { p, ctx, err } = await apriAl('2026-06-18');
    // Dalla 3.46 la card spese torna com'era fino alla 3.44: pulsante in alto a destra,
    // grafico chiuso all'apertura (senza piu' la barretta, 4.0). Il pulsante apre il grafico nuovo.
    const visibile = (sel) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && e.offsetParent !== null; }, sel);
    ok('il pulsante del grafico e\' nella card delle spese', await p.evaluate(() => !!document.querySelector('.hero-spese #spark-toggle')));
    ok('all\'apertura il grafico e\' chiuso', !(await visibile('.ritmo-card')));
    await p.click('#spark-toggle');
    ok('premendo il pulsante compare il grafico nuovo', await visibile('.ritmo-card'));
    ok('il vecchio grafico degli ultimi 6 mesi non torna', !(await p.$('.spark-card')));
    const info = await p.evaluate(() => ({
      tit: document.querySelector('.ritmo-tit')?.innerText || '',
      sub: document.querySelector('.ritmo-sub')?.innerText || '',
      totale: document.querySelector('.big-spese')?.innerText || '',
      badge: document.querySelector('.hero-spese .delta')?.className || '',
      sopra: document.querySelector('.ritmo-svg .graf-linea')?.classList.contains('sopra'),
    }));
    ok('la frase dice come chiude il mese', /chiudi giugno intorno a/.test(info.tit), info.tit);
    const dett = () => p.locator('.ritmo-card .ebar-detail').innerText();
    const finora = euro((await dett()).split('·')[1].split('\n')[0]);
    ok('all\'apertura il dettaglio e\' di oggi e coincide col totale', Math.round(finora) === Math.round(euro(info.totale)), `${finora} vs ${info.totale}`);
    ok('grafico e percentuale dicono la stessa cosa', info.sopra === info.badge.includes('worse'), `${info.badge} / sopra=${info.sopra}`);
    const box = await p.locator('.ritmo-svg').boundingBox();
    await p.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2);
    const tip = await dett();
    ok('toccando il grafico compare il giorno', /\d+\/06/.test(tip) && /di solito/.test(tip), tip.replace(/\n/g, ' '));
    // regressione 3.48: fino alla 3.47 un timer chiudeva il riquadro dopo 1,8 s
    await p.waitForTimeout(2500);
    ok('il dettaglio scelto resta', await dett() === tip);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2, { steps: 5 });
    await p.mouse.up();
    const tip2 = await dett();
    ok('trascinando il dettaglio segue il dito e resta', tip2 !== tip, `${tip.split('\n')[0]} -> ${tip2.split('\n')[0]}`);
    ok('il riquadro sta sotto al grafico, mai sopra', await p.evaluate(() =>
      document.querySelector('.ritmo-card .ebar-detail').getBoundingClientRect().top >= document.querySelector('.ritmo-svg').getBoundingClientRect().bottom));
    await p.click('#spark-toggle');
    ok('ripremendo il pulsante il grafico si richiude', !(await visibile('.ritmo-card')));
    await p.click('#spark-toggle');
    await p.click('#prev');
    await p.waitForTimeout(100);
    ok('cambiando mese il grafico resta aperto', await visibile('.ritmo-card'));
    ok('un mese passato mostra il riepilogo', /maggio chiuso a/i.test(await p.locator('.ritmo-tit').innerText()));
    // vista per anno (dalla 3.47): stesso pulsante, stesso grafico, conti sull'anno
    await p.click('.barra-schede [data-t="anno"]');
    ok('il "+" sta in basso a destra, accanto alla barra, senza coprirla', await p.evaluate(() => {
      const b = document.getElementById('btn-add').getBoundingClientRect(), n = document.getElementById('bottom-nav').getBoundingClientRect();
      return innerWidth - b.right < 24 && innerHeight - b.bottom < 40 && n.right < b.left && b.width >= 44;
    }));
    await p.waitForTimeout(100);
    ok('anche nella vista per anno c\'e\' il pulsante', !!(await p.$('.hero-spese #spark-toggle')));
    if (!(await visibile('.ritmo-card'))) await p.click('#spark-toggle');
    const anno = await p.evaluate(() => ({
      tit: document.querySelector('.ritmo-tit')?.innerText || '',
      sub: document.querySelector('.ritmo-sub')?.innerText || '',
      totale: document.querySelector('.big-spese')?.innerText || '',
      righe: document.querySelectorAll('.ritmo-svg .rg:not(.rgv)').length,
      verticali: document.querySelectorAll('.ritmo-svg .rgv').length,
      // distanza fra due numeri vicini dell'asse, in altezze di riga (sotto 1 si toccano)
      stacco: (() => { const r = [...document.querySelectorAll('.ritmo-svg .ry')].map(t => t.getBoundingClientRect()).sort((a, b) => a.top - b.top);
        return Math.min(...r.slice(1).map((b, i) => (b.top - r[i].top) / parseFloat(getComputedStyle(document.querySelector('.ritmo-svg .ry')).fontSize))); })(),
      mesi: document.querySelectorAll('.ritmo-svg .rx').length,
    }));
    ok('per anno la frase dice come chiude l\'anno', /chiudi il 2026 intorno a/.test(anno.tit), anno.tit);
const finoraAnno = euro((await dett()).split('·')[1].split('\n')[0]);
    ok('per anno il dettaglio di oggi coincide col totale del riquadro', Math.round(finoraAnno) === Math.round(euro(anno.totale)), `${finoraAnno} vs ${anno.totale}`);
    ok('griglia leggibile anche sulle decine di migliaia (numeri staccati)', anno.righe >= 4 && anno.righe <= 11 && anno.stacco >= 1, `${anno.righe} righe, stacco ${anno.stacco.toFixed(2)}`);
    ok('una linea verticale per mese', anno.verticali === 12, `${anno.verticali}`);
    ok('asse dell\'anno con le iniziali dei 12 mesi', anno.mesi === 12, `${anno.mesi}`);
    ok('nessun errore JavaScript', err.length === 0, err.join(' | '));
    await ctx.close();

    const inizio = await apriAl('2026-06-02');
    ok('nei primi giorni la percentuale tace ma il grafico c\'e\'',
      !(await inizio.p.$('.hero-spese .delta')) && !!(await inizio.p.$('#spark-wrap .ritmo-card')));
    await inizio.ctx.close();

    // 4.0: l'app resta aperta in sottofondo per giorni, poi torna in primo piano
    const g = await apriAl('2026-06-18');
    const torna = async (giorno) => {
      await g.p.clock.setFixedTime(new Date(`${giorno}T09:00:00`));
      await g.p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await g.p.waitForTimeout(300);
      await g.p.waitForSelector('#app-root > *');
    };
    const registrati = () => g.p.evaluate(async () => (await (await import('./js/core/db.js')).dbAll('movimenti')).filter(m => m.id.startsWith('gen-prova-')).length);
    await g.p.evaluate(async () => {
      const db = await import('./js/core/db.js');
      await db.dbAdd('ricorrenti', { id: 'prova', nome: 'Prova', tipo: 'spesa', frequenza: 'mensile', giorno: 20, imp: 9, macro: 'Casa', cat: 'Utenze', sub: '', conto: '', tag: [], modalita: 'fisso', attiva: true, dataInizio: '2026-06-20', prossima: '2026-06-20', fineTipo: 'mai', generati: 0 });
      location.hash = '#/nuovo';
    });
    await g.p.waitForSelector('#btn-annulla', { state: 'visible' });
    await torna('2026-06-21');
    ok('nuovo giorno con un modulo aperto: non si perde quello che si scrive', await registrati() === 0);
    await g.p.evaluate(() => { location.hash = '#/patrimonio'; });
    await g.p.waitForSelector('.net-card');
    await torna('2026-06-21');
    await g.p.waitForSelector('.net-card');
    ok('nuovo giorno: la ricorrenza scaduta si registra senza riaprire l\'app, sulla stessa pagina', await registrati() === 1 && g.p.url().endsWith('#/patrimonio'), String(await registrati()));
    ok('nessun errore JavaScript', g.err.length === 0, g.err.join(' | '));
    await g.ctx.close();
  }
} catch (e) {
  falliti++;
  console.log(`  FAIL eccezione nel collaudo — ${e.stack || e.message}`);
} finally {
  await browser.close();
  server.close();
}

console.log(`\n${passati} passati, ${falliti} falliti\n`);
process.exit(falliti ? 1 : 0);

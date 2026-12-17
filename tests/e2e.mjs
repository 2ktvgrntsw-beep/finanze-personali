// tests/e2e.mjs — Collaudo nel browser vero (Playwright + Chromium).
// Si esegue con: node tests/e2e.mjs
//
// Apre l'app come farebbe una persona, su un profilo pulito, e controlla le cose
// che i test di logica pura (tests/unit.mjs) non possono vedere:
//   1. ogni file elencato in ASSETS del service worker esiste davvero (niente 404:
//      un file mancante rompe l'installazione offline sul telefono);
//   2. il primo avvio carica i dati senza errori;
//   3. il secondo avvio non duplica niente (seed e migrazioni idempotenti);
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

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = fileURLToPath(new URL('..', import.meta.url));

let falliti = 0, passati = 0;
const ok = (nome, cond, extra = '') => {
  if (cond) { passati++; console.log(`  ok   ${nome}`); }
  else { falliti++; console.log(`  FAIL ${nome}${extra ? ' — ' + extra : ''}`); }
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

  console.log('\nprimo avvio');
  let primo;
  {
    const t0 = Date.now();
    await page.goto(BASE);
    await attendiAvvio(page);
    ok(`l'app si avvia (${((Date.now() - t0) / 1000).toFixed(1)} s)`, true);
    const testo = await page.textContent('#app-root');
    ok('nessun messaggio "Errore all\'avvio"', !testo.includes("Errore all'avvio"), testo.slice(0, 200));
    primo = await contaRecord(page);
    ok('storico movimenti caricato', primo.movimenti > 1000, `movimenti: ${primo.movimenti}`);
    ok('buste paga caricate', primo.stipendi > 0, `stipendi: ${primo.stipendi}`);
    ok('bollette caricate', primo.bollette > 0, `bollette: ${primo.bollette}`);
    ok('consumi mensili caricati', primo.consumiMensili > 0, `consumi: ${primo.consumiMensili}`);
    ok('conti caricati', primo.conti > 0, `conti: ${primo.conti}`);
    ok('730, CU e interventi nello store fisco (3.65)', primo.fisco > 0, `fisco: ${primo.fisco}`);
    ok('nessun errore JavaScript al primo avvio', errori.length === 0, errori.join(' | '));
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

  console.log('\nstore fisco svuotato (ripristino da un backup senza fisco): torna al riavvio');
  {
    await page.evaluate(() => new Promise((res, rej) => {
      const req = indexedDB.open('FinanzePersonaliDB');
      req.onsuccess = () => {
        const db = req.result, t = db.transaction('fisco', 'readwrite');
        t.objectStore('fisco').clear();
        t.oncomplete = () => { db.close(); res(); };
        t.onerror = () => rej(t.error);
      };
      req.onerror = () => rej(req.error);
    }));
    await page.reload();
    await attendiAvvio(page);
    const dopo = await contaRecord(page);
    ok(`fisco di nuovo completo (${primo.fisco})`, dopo.fisco === primo.fisco, `dopo ${dopo.fisco}`);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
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
      analisi: [{}, { macro: s.macro }, { macro: s.macro, cat: s.cat }],
      movimenti: [{}, { periodo: 'anno' }],
      ricerca: [{}, { q: 'a' }],
      andamento: [{ voce: 'risparmio' }, { voce: 'desideri' }, { voce: 'emergenza' }, { voce: 'investito' }],
      'una-tantum': [{}, { anno: '2025' }],
    };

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
            largo: document.documentElement.scrollWidth > window.innerWidth ? document.documentElement.scrollWidth : 0 };
        }, hash);
        await page.waitForTimeout(50);   // lascia sfogare eventuali errori asincroni
        const problemi = [...errori];
        if (esito.errore) problemi.unshift(esito.errore.split('\n').slice(0, 2).join(' '));
        else {
          if (!esito.figli && rotta !== 'paniere') problemi.push('schermata vuota');
          if (/\bNaN\b|\bundefined\b/.test(esito.testo)) problemi.push('testo con NaN/undefined');
          if (esito.largo) problemi.push(`la pagina scorre di lato (${esito.largo}px su ${await page.evaluate(() => window.innerWidth)})`);
        }
        ok(hash, problemi.length === 0, problemi.join(' | '));
      }
    }
    const t = await toastVisibili();
    ok('nessun avviso di salvataggio fallito', !t.some(x => /non salvat|non riuscit|Riprova/i.test(x)), t.join(' | '));
  }

  console.log('\nbollette: modifiche e cancellazioni sopravvivono al riavvio');
  {
    // Fino alla 3.43 il seed riscriveva tutte le bollette e non ricordava quelle
    // cancellate. Qui si fa come l'utente: si corregge e si cancella, poi si riavvia.
    const bollette = () => page.evaluate(async () => {
      const { dbAll } = await import('./js/core/db.js');
      return Object.fromEntries((await dbAll('bollette')).map(b => [b.id, b]));
    });
    const ids = await page.evaluate(async () => {
      const { BOLLETTE_SEED } = await import('./js/core/bolletteSeedData.js');
      const { eliminaBolletta, salvaBolletta, bollettaById } = await import('./js/services/energiaService.js');
      const campione = BOLLETTE_SEED.find(b => b.canone != null);
      const daCancellare = BOLLETTE_SEED.find(b => b.id !== campione.id);
      // il caso peggiore di prima: la campione corretta a mano col canone svuotato
      await salvaBolletta({ ...bollettaById(campione.id), canone: null, totale: 999.99, origine: 'manuale' });
      await eliminaBolletta(daCancellare.id);
      const altra = BOLLETTE_SEED.find(b => b.id !== campione.id && b.id !== daCancellare.id);
      return { campione: campione.id, cancellata: daCancellare.id, altra: altra.id, nSeed: BOLLETTE_SEED.length };
    });
    errori.length = 0;
    await page.reload();
    await attendiAvvio(page);
    let b = await bollette();
    ok('la bolletta corretta a mano resta corretta', b[ids.campione]?.totale === 999.99, `totale ${b[ids.campione]?.totale}`);
    ok('la bolletta cancellata non ricompare', !b[ids.cancellata]);

    // Telefono fermo alla 3.43: niente lista delle cancellate, vecchio flag acceso, e
    // una bolletta del seed cancellata con la versione vecchia (senza registrarla).
    await page.evaluate(async ({ altra }) => {
      const { dbDelete, dbAdd } = await import('./js/core/db.js');
      await dbDelete('meta', 'seed_bollette_cancellate');
      await dbDelete('meta', 'seed_bollette_impronta');
      await dbAdd('meta', { chiave: 'seed_bollette_completato', valore: true });
      await dbDelete('bollette', altra);
    }, ids);
    await page.reload();
    await attendiAvvio(page);
    b = await bollette();
    ok('aggiornando dalla 3.43 le bollette gia\' cancellate restano cancellate', !b[ids.altra] && !b[ids.cancellata]);
    ok('...e la correzione a mano resta', b[ids.campione]?.totale === 999.99);
    const n1 = Object.keys(b).length;
    await page.reload();
    await attendiAvvio(page);
    const n2 = Object.keys(await bollette()).length;
    ok(`numero di bollette stabile fra un avvio e l'altro (${n1})`, n1 === n2 && n1 === ids.nSeed - 2, `${n1} poi ${n2}`);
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
    const apriTag = async (nome) => {
      await page.locator('[data-tag]', { hasText: nome }).first().click();
      await page.waitForSelector('.sheet');
    };

    await page.goto(BASE + '#/impostazioni');
    await attendiAvvio(page);
    await page.click('#gestisci-tag');
    await page.waitForSelector('[data-tag]');
    const riga = await page.locator('[data-tag="Sicilia"]').innerText();
    ok('la schermata Tag elenca il tag con movimenti e ricorrenze', /3 movimenti/.test(riga) && (!ids.ric || /1 ricorrenza/.test(riga)), riga.replace(/\n/g, ' '));

    // rinomina
    await apriTag('Sicilia');
    await page.fill('#t-nome', 'Sicilia 2025');
    await page.click('#t-rinomina');
    await page.waitForSelector('[data-tag="Sicilia 2025"]');
    await page.reload();
    await attendiAvvio(page);
    let s = await leggi();
    ok('rinomina: tutti i movimenti hanno il nome nuovo', ids.scelti.every(id => s.tagDi[id].includes('Sicilia 2025')));
    ok('rinomina: il nome vecchio non e\' rimasto da nessuna parte', !s.tutti.includes('Sicilia'));
    // la prima ricorrenza e' quella della rata del mutuo, ricostruita a ogni avvio:
    // fino alla 3.48 il riavvio le azzerava i tag
    ok('rinomina: anche la ricorrenza (e quindi i movimenti futuri), anche dopo un riavvio', !ids.ric || JSON.stringify(s.ric) === '["Sicilia 2025"]', JSON.stringify(s.ric));

    // unione: "mare" dentro "Sicilia 2025"
    await page.waitForSelector('[data-tag="mare"]');
    await apriTag('mare');
    await page.fill('#t-nome', 'Sicilia 2025');
    await page.click('#t-rinomina');
    await page.click('#cf-si');   // "esiste gia': unire?"
    await page.waitForFunction(() => !document.querySelector('[data-tag="mare"]'));
    s = await leggi();
    ok('unione: il movimento che li aveva entrambi ne tiene uno solo', JSON.stringify(s.tagDi[ids.scelti[0]]) === '["Sicilia 2025"]', JSON.stringify(s.tagDi[ids.scelti[0]]));

    // eliminazione
    await apriTag('Sicilia 2025');
    await page.click('#t-elimina');
    await page.click('#cf-si');
    await page.waitForFunction(() => !document.querySelector('[data-tag="Sicilia 2025"]'));
    s = await leggi();
    ok('eliminazione: il tag sparisce dai movimenti', ids.scelti.every(id => !(s.tagDi[id] || []).length) && !s.tutti.includes('Sicilia 2025'));
    ok('eliminazione: i movimenti restano tutti', s.nMov === nPrima, `${nPrima} -> ${s.nMov}`);
    ok('eliminazione: tolto anche dalla ricorrenza', !ids.ric || JSON.stringify(s.ric) === '[]');

    // "una tantum" e' protetto; dal tag si arriva all'analisi
    await page.evaluate(async (id) => {
      const { applicaTagBulk } = await import('./js/services/movimentiService.js');
      await applicaTagBulk([id], 'una tantum');
    }, ids.scelti[1]);
    await page.reload();   // siamo gia' su #/tag: goto sullo stesso indirizzo non ridisegna
    await attendiAvvio(page);
    await page.waitForSelector('[data-tag="una tantum"]');
    await apriTag('una tantum');
    ok('"una tantum" non ha il campo per rinominarlo', !(await page.$('#t-nome')) && !!(await page.$('#t-elimina')));
    await page.click('#t-analisi');
    await page.waitForFunction(() => location.hash.startsWith('#/analisi'));
    await page.waitForTimeout(150);
    ok('"Vedi in Analisi" apre l\'analisi per tag con il tag scelto',
      await page.evaluate(() => !!document.querySelector('#head-seg [data-t="tag"].on') && document.getElementById('app-root').innerText.includes('una tantum')));
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nfondo pensione: il conto Cometa nel patrimonio e i versamenti volontari');
  {
    errori.length = 0;
    const leggi = () => page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const P = await import('./js/services/patrimonioService.js');
      const { saldoStimato } = await import('./js/services/contiService.js');
      const F = await import('./js/services/fondoPensioneService.js');
      const c = state.conti.find(x => x.nome === 'Cometa');
      const serie = P.serieStoricoPatrimonio().punti;
      return {
        fondo: !!(c && c.fondoPensione), valore: c ? saldoStimato(c) : 0, netto: P.patrimonioNetto(),
        liquido: P.patrimonioLiquido(), primo: serie[0].valore, buste: F.contributiBusteFino(),
      };
    });
    const prima = await leggi();
    // come l'utente: crea il conto "Cometa" fra gli investimenti
    await page.evaluate(async () => {
      const { saveConto } = await import('./js/services/contiService.js');
      await saveConto({ nome: 'Cometa', tipo: 'investimenti', saldo_iniziale: 0, data_saldo: '2026-12-01' });
    });
    await page.reload();
    await attendiAvvio(page);
    const dopo = await leggi();
    ok('al riavvio il conto Cometa diventa il fondo pensione', dopo.fondo);
    ok('vale i contributi di tutte le buste', dopo.valore === dopo.buste && dopo.buste > 40000, `${dopo.valore}`);
    ok('il patrimonio netto sale di quei contributi', Math.round(dopo.netto - prima.netto) === Math.round(dopo.buste), `${prima.netto} -> ${dopo.netto}`);
    ok('il patrimonio liquido non cambia', Math.round(dopo.liquido) === Math.round(prima.liquido));
    ok('lo storico parte quasi dove partiva (nel 2016 il fondo era appena iniziato)', Math.abs(dopo.primo - prima.primo) < 1000, `${prima.primo} -> ${dopo.primo}`);

    // il primo versamento volontario
    await page.evaluate(async () => {
      const { saveMovimento } = await import('./js/services/movimentiService.js');
      const { todayISO } = await import('./js/core/utils.js');
      await saveMovimento({ tipo: 'trasferimento', conto: 'Conto Corrente CREDEM', contoDest: 'Cometa', imp: 1000, data: todayISO(), desc: 'Versamento volontario Cometa' });
    });
    await page.reload();
    await attendiAvvio(page);
    const vers = await leggi();
    ok('il volontario si aggiunge al conto Cometa', Math.round(vers.valore - dopo.valore) === 1000, `${dopo.valore} -> ${vers.valore}`);
    ok('...e il patrimonio netto non cambia (e\' un trasferimento)', Math.round(vers.netto) === Math.round(dopo.netto));

    await page.goto(BASE + '#/stipendi-fondo');
    await page.waitForSelector('#ded-card .fr-sub');
    const pagina = await page.evaluate(() => document.getElementById('app-root').innerText);
    ok('pagina Fondo pensione: c\'e\' la voce "Versamenti volontari"', /Versamenti volontari/.test(pagina));
    const ded = await page.locator('#ded-card').innerText();
    ok('la barra della deduzione dell\'anno somma il volontario', /versamenti volontari 1\.?000,00/i.test(ded), ded.replace(/\n/g, ' '));
    ok('e ricorda di indicarli nel 730', /730/.test(await page.locator('#ded-card').innerText()));

    await page.goto(BASE + '#/investimenti');
    await page.waitForSelector('[data-fondo-buste]');
    ok('in Investimenti il fondo mostra i contributi dalle buste', true);

    // saveConto (es. modifica dal Patrimonio) non deve cancellare il segno di fondo
    await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { saveConto } = await import('./js/services/contiService.js');
      await saveConto({ ...state.conti.find(x => x.nome === 'Cometa'), note: 'modificato' });
    });
    await page.reload();
    await attendiAvvio(page);
    ok('salvare il conto non toglie il segno di fondo pensione', (await leggi()).fondo);

    // l'utente lo scollega dalla scheda del conto: resta scollegato anche dopo un riavvio
    await page.goto(BASE + '#/conti');
    await page.waitForSelector('.conto-riga[data-conto]');
    await page.locator('.conto-riga[data-conto]', { hasText: 'Cometa' }).first().click();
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
      const fid = state.strumenti.find(x => x.nome === 'PAC Fideuram');
      const movFid = state.movimenti.filter(m => m.strumentoId === fid?.id);
      return {
        senzaTip: state.strumenti.filter(x => !x.tipologia).map(x => x.nome),
        fid: fid?.tipologia, catFid: [...new Set(movFid.map(m => m.cat))],
        invSenzaCat: state.movimenti.filter(m => m.strumentoId && !m.cat).length,
        catInv: [...new Set(state.categorie.filter(c => c.macro === 'Investimenti').map(c => c.cat))],
      };
    });
    ok('ogni strumento ha la sua tipologia', !info.senzaTip.length, info.senzaTip.join(', '));
    ok('PAC Fideuram e\' un Fondo', info.fid === 'Fondi');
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
    await page.fill('#fld-desc', 'Versamento PAC Fid');
    await page.waitForSelector('.sugg-item');
    const sugg = await page.locator('.sugg-item').first().innerText();
    ok('il suggerimento dice dove vanno i soldi', /→ Fideuram · PAC Fideuram/.test(sugg), sugg.replace(/\n/g, ' '));
    await page.fill('#fld-desc', 'Versamento PAC Fideuram');
    await page.locator('#fld-desc').blur();
    await page.waitForSelector('#pick-strumento', { timeout: 3000 }).catch(() => {});
    const campo = async (sel) => ((await page.$(sel)) ? (await page.locator(sel).innerText()) : '');
    ok('scritto il nome, si compila da solo il conto di partenza', /Conto Corrente CREDEM/.test(await campo('#pick-conto')), await campo('#pick-conto'));
    ok('...la destinazione', (await campo('#pick-conto-dest')).trim() === 'Fideuram', await campo('#pick-conto-dest'));
    ok('...e lo strumento con la sua tipologia', /PAC Fideuram · Fondi/.test(await campo('#pick-strumento')), await campo('#pick-strumento'));
    await page.click('#pick-imp');
    for (const k of ['5', '0', '0', 'ok']) await page.click(`.numpad button[data-k="${k}"]`);
    await page.click('#salva');
    await page.waitForFunction(() => !location.hash.startsWith('#/nuovo'));
    const nuovo = await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { todayISO } = await import('./js/core/utils.js');
      const m = state.movimenti.filter(x => x.desc === 'Versamento PAC Fideuram' && x.data === todayISO() && x.origine === 'utente').pop();
      const s = m && state.strumenti.find(x => x.id === m.strumentoId);
      return m ? { tipo: m.tipo, imp: m.imp, dest: m.contoDest, strumento: s?.nome, cat: `${m.macro} › ${m.cat} › ${m.sub}` } : null;
    });
    ok('salvato come trasferimento da 500 € su Fideuram', nuovo && nuovo.tipo === 'trasferimento' && nuovo.imp === 500 && nuovo.dest === 'Fideuram', JSON.stringify(nuovo));
    ok('nello strumento giusto, gia\' classificato', nuovo && nuovo.strumento === 'PAC Fideuram' && nuovo.cat === 'Investimenti › Fondi › PAC Fideuram', JSON.stringify(nuovo));

    // pagina Investimenti: ripartizione, righe singole, archivio
    await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { impostaChiuso } = await import('./js/services/strumentiService.js');
      await impostaChiuso(state.strumenti.find(x => x.nome === 'PAC Satispay').id, true);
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
        satispayFuori: fuori.some(t => /PAC Satispay/.test(t)),
        binanceSezione: [...root.querySelectorAll('.section-lbl')].some(e => /Binance/.test(e.innerText)),
        binanceRiga: fuori.some(t => /^Binance\n/.test(t)),
      };
    });
    ok('Investimenti mostra come sono ripartiti i soldi', inv.ripart, inv.testo);
    ok('lo strumento chiuso sta nell\'Archivio, chiuso', /PAC Satispay/.test(inv.archivio) && inv.archivioAperto === false && !inv.satispayFuori,
      JSON.stringify({ a: inv.archivio.slice(0, 120), aperto: inv.archivioAperto, fuori: inv.satispayFuori }));
    ok('un conto con un solo strumento e\' una riga sola', !inv.binanceSezione && inv.binanceRiga, JSON.stringify({ sez: inv.binanceSezione, riga: inv.binanceRiga }));
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\npatrimonio: toccando un conto si scrive il valore di oggi');
  {
    errori.length = 0;
    await page.goto(BASE + '#/patrimonio');
    await page.waitForSelector('.gruppo-head[data-gruppo="liquidita"]');
    const riga = () => page.locator('.conto-riga[data-conto]', { hasText: 'Conto Corrente CREDEM' }).first();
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
      return saldoStimato(state.conti.find(c => c.nome === 'Conto Corrente CREDEM'));
    });
    ok('dopo il riavvio il conto vale esattamente quanto scritto', (await saldo()) === 1234.56, `${await saldo()}`);
    await page.evaluate(async () => {
      const { saveMovimento } = await import('./js/services/movimentiService.js');
      const { todayISO } = await import('./js/core/utils.js');
      await saveMovimento({ tipo: 'spesa', macro: 'Casa', cat: 'Utenze', conto: 'Conto Corrente CREDEM', imp: 34.56, data: todayISO(), desc: 'Prova' });
    });
    ok('e poi continua ad aggiornarsi coi movimenti', (await saldo()) === 1200, `${await saldo()}`);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\ninvestimenti: si gestiscono solo dagli strumenti');
  {
    errori.length = 0;
    await page.goto(BASE + '#/categorie');
    await page.waitForSelector('.cat-acc-head[data-macro="Investimenti"]');
    ok('Categorie: Investimenti senza matita', !(await page.$('[data-gest-macro="Investimenti"]')));
    await page.click('.cat-acc-head[data-macro="Investimenti"]');
    await page.waitForSelector('[data-vai-investimenti]');
    ok('...e senza matite sulle sue categorie', !(await page.$('[data-gest-cat^="Investimenti|"]')) && !(await page.$('[data-gest-sub^="Investimenti|"]')));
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
    // (Cometa ricollegato come fondo pensione: buste + volontari = un gruppo con titolo)
    await page.evaluate(async () => {
      const { state } = await import('./js/core/store.js');
      const { impostaFondoPensione } = await import('./js/services/fondoPensioneService.js');
      await impostaFondoPensione(state.conti.find(c => c.nome === 'Cometa').id, true);
    });
    await page.goto(BASE + '#/investimenti');
    await page.waitForSelector('[data-conto-titolo]');
    const nomeConto = 'Cometa';
    await page.click('[data-conto-titolo="Cometa"]');
    await page.waitForFunction(() => location.hash.startsWith('#/dettaglio-investimento'));
    await page.waitForSelector('.spark-title');
    ok('in Investimenti il nome del conto apre il suo grafico del versato', /Andamento versato nel tempo/i.test(await page.locator('.spark-title').first().innerText()), nomeConto);
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\nstipendi: la tredicesima e\' una busta a parte');
  {
    errori.length = 0;
    await page.goto(BASE + '#/stipendi-storico');
    await page.waitForSelector('#app-root .eboll-nm');
    const nomi = await page.evaluate(() => [...document.querySelectorAll('.eboll-nm')].map(e => e.innerText.trim()));
    ok('nello storico le tredicesime 2022-2025 sono buste loro', ['2022', '2023', '2024', '2025'].every(a => nomi.includes('Tredicesima ' + a)), nomi.filter(n => /Tredicesima/.test(n)).join(', '));

    // dal modulo: prima la tredicesima di dicembre 2026, poi la busta di dicembre
    const salva = async ({ tredicesima, netto }) => {
      await page.goto(BASE + '#/stipendio-nuovo');
      await page.waitForSelector('#f-13sep');
      await page.selectOption('#f-mese', '12');
      await page.selectOption('#f-anno', '2026');
      await page.selectOption('#f-datore', 'Schneider');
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
    ok('dicembre e tredicesima convivono, nessuna sovrascrive l\'altra', dic.length === 2 && dic.some(b => b.id === '2026-12-Schneider-13' && b.tipo === 'tredicesima' && b.netto === 2000) && dic.some(b => b.id === '2026-12-Schneider' && b.netto === 2500), JSON.stringify(dic));
    ok('nessuna domanda "esiste gia\'" fra le due', !(await page.$('#cf-si')));
    ok('nessun errore JavaScript', errori.length === 0, errori.join(' | '));
  }

  console.log('\ncerca: i filtri per categoria funzionano');
  {
    errori.length = 0;
    await page.goto(BASE + '#/ricerca');
    await page.waitForSelector('#toggle-filtri');
    await page.click('#toggle-filtri');
    const macro = await page.$$eval('#f-macro option', o => o.map(x => x.value).filter(Boolean));
    const scelta = macro.includes('Casa') ? 'Casa' : macro[0];
    await page.selectOption('#f-macro', scelta);
    await page.waitForFunction(() => !document.querySelector('#f-cat').disabled, null, { timeout: 3000 }).catch(() => {});
    const leggi = () => page.evaluate(() => ({
      aperto: getComputedStyle(document.querySelector('#pannello-filtri')).display !== 'none',
      macro: document.querySelector('#f-macro').value,
      cat: document.querySelector('#f-cat').value,
      categorie: [...document.querySelectorAll('#f-cat option')].map(o => o.value).filter(Boolean),
      btn: document.querySelector('#toggle-filtri').textContent.trim(),
      righe: [...document.querySelectorAll('#ris [data-mov] .cls')].map(e => e.textContent),
    }));
    const dopoMacro = await leggi();
    ok('scelta la macro il pannello resta aperto e la tiene', dopoMacro.aperto && dopoMacro.macro === scelta && dopoMacro.btn === 'Filtri · 1', JSON.stringify({ ...dopoMacro, righe: dopoMacro.righe.length }));
    ok('...e mostra solo i movimenti di quella macro', dopoMacro.righe.length > 0 && dopoMacro.righe.every(c => c.startsWith(scelta)), String(dopoMacro.righe.length));
    if (dopoMacro.categorie.length) {
      await page.selectOption('#f-cat', dopoMacro.categorie[0]);
      await page.waitForFunction(() => !document.querySelector('#f-sub').disabled, null, { timeout: 3000 }).catch(() => {});
      const dopoCat = await leggi();
      ok('scelta la categoria il pannello resta aperto e la tiene', dopoCat.aperto && dopoCat.cat === dopoMacro.categorie[0] && dopoCat.btn === 'Filtri · 2', JSON.stringify({ ...dopoCat, righe: dopoCat.righe.length }));
      ok('...e mostra solo quella categoria', dopoCat.righe.length > 0 && dopoCat.righe.every(c => c.startsWith(scelta + ' › ' + dopoMacro.categorie[0])), String(dopoCat.righe.length));
    }
    await page.click('#f-reset');
    const dopoReset = await leggi();
    ok('Azzera filtri svuota i filtri ma lascia il pannello aperto', dopoReset.aperto && dopoReset.btn === 'Filtri' && dopoReset.macro === '', JSON.stringify({ ...dopoReset, righe: dopoReset.righe.length }));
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
    ok('lo storico (1 MB) non si rilegge agli avvii successivi', !stato.storico, JSON.stringify(stato));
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
      await p.evaluate(async (oggi) => {
        const { dbAll, dbDelete } = await import('./js/core/db.js');
        for (const m of await dbAll('movimenti')) if (m.data > oggi) await dbDelete('movimenti', m.id);
      }, data);
      await p.reload();
      await attendiAvvio(p);
      return { p, ctx, err };
    };
    const euro = (t) => Number((t || '').replace(/[^\d,]/g, '').replace(',', '.'));

    const { p, ctx, err } = await apriAl('2026-06-18');
    // Dalla 3.46 la card spese torna com'era fino alla 3.44: pulsante in alto a destra,
    // grafico chiuso all'apertura, barretta sotto. Il pulsante apre il grafico nuovo.
    const visibile = (sel) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && e.offsetParent !== null; }, sel);
    ok('il pulsante del grafico e\' nella card delle spese', await p.evaluate(() => !!document.querySelector('.hero-spese #spark-toggle')));
    ok('all\'apertura il grafico e\' chiuso', !(await visibile('.ritmo-card')));
    ok('la barretta "dove sto col mese" c\'e\'', await visibile('.pace'));
    await p.click('#spark-toggle');
    ok('premendo il pulsante compare il grafico nuovo', await visibile('.ritmo-card'));
    ok('il vecchio grafico degli ultimi 6 mesi non torna', !(await p.$('.spark-card')));
    const info = await p.evaluate(() => ({
      tit: document.querySelector('.ritmo-tit')?.innerText || '',
      sub: document.querySelector('.ritmo-sub')?.innerText || '',
      totale: document.querySelector('.big-spese')?.innerText || '',
      badge: document.querySelector('.hero-spese .delta')?.className || '',
      sopra: document.querySelector('.ritmo-svg .rc')?.classList.contains('sopra'),
    }));
    ok('la frase dice come chiude il mese', /chiudi giugno intorno a/.test(info.tit), info.tit);
    const finora = euro((info.sub.match(/finora ([^,]+)/) || [])[1]);
    ok('"finora" coincide col totale del riquadro', Math.round(finora) === Math.round(euro(info.totale)), `${finora} vs ${info.totale}`);
    ok('grafico e percentuale dicono la stessa cosa', info.sopra === info.badge.includes('worse'), `${info.badge} / sopra=${info.sopra}`);
    const box = await p.locator('.ritmo-svg').boundingBox();
    await p.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2);
    const tip = await p.locator('.ritmo-tip').innerText();
    ok('toccando il grafico compare il giorno', /\d+\/06/.test(tip) && /di solito/.test(tip), tip.replace(/\n/g, ' '));
    // regressione 3.48: fino alla 3.47 un timer chiudeva il riquadro dopo 1,8 s
    const tipAperto = () => p.evaluate(() => document.querySelector('.ritmo-tip').classList.contains('on'));
    await p.waitForTimeout(2500);
    ok('il riquadro resta aperto finche\' non ritocchi', await tipAperto());
    // trascinando il dito il riquadro segue il giorno, e resta aperto
    await p.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2, { steps: 5 });
    await p.mouse.up();
    const tip2 = await p.locator('.ritmo-tip').innerText();
    ok('trascinando il riquadro segue il dito e resta aperto', (await tipAperto()) && tip2 !== tip, `${tip.split('\n')[0]} -> ${tip2.split('\n')[0]}`);
    await p.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2);
    ok('ritoccando il grafico il riquadro scompare', !(await tipAperto()));
    await p.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2);
    ok('e un altro tocco lo fa ricomparire', await tipAperto());
    await p.click('#spark-toggle');
    ok('ripremendo il pulsante il grafico si richiude', !(await visibile('.ritmo-card')));
    await p.click('#spark-toggle');
    await p.click('#prev');
    await p.waitForTimeout(100);
    ok('cambiando mese il grafico resta aperto', await visibile('.ritmo-card'));
    ok('un mese passato mostra il riepilogo', /maggio chiuso a/i.test(await p.locator('.ritmo-tit').innerText()));
    // vista per anno (dalla 3.47): stesso pulsante, stesso grafico, conti sull'anno
    await p.click('#head-seg button[data-p="anno"]');
    await p.waitForTimeout(100);
    ok('anche nella vista per anno c\'e\' il pulsante', !!(await p.$('.hero-spese #spark-toggle')));
    if (!(await visibile('.ritmo-card'))) await p.click('#spark-toggle');
    const anno = await p.evaluate(() => ({
      tit: document.querySelector('.ritmo-tit')?.innerText || '',
      sub: document.querySelector('.ritmo-sub')?.innerText || '',
      totale: document.querySelector('.big-spese')?.innerText || '',
      righe: document.querySelectorAll('.ritmo-svg .rg').length,
      mesi: document.querySelectorAll('.ritmo-svg .rx').length,
    }));
    ok('per anno la frase dice come chiude l\'anno', /chiudi il 2026 intorno a/.test(anno.tit), anno.tit);
    const finoraAnno = euro((anno.sub.match(/finora ([^,]+)/) || [])[1]);
    ok('per anno "finora" coincide col totale del riquadro', Math.round(finoraAnno) === Math.round(euro(anno.totale)), `${finoraAnno} vs ${anno.totale}`);
    ok('griglia leggibile anche sulle decine di migliaia (al massimo 5 righe)', anno.righe <= 5, `${anno.righe} righe`);
    ok('asse dell\'anno con le iniziali dei 12 mesi', anno.mesi === 12, `${anno.mesi}`);
    ok('nessun errore JavaScript', err.length === 0, err.join(' | '));
    await ctx.close();

    const inizio = await apriAl('2026-06-02');
    ok('nei primi giorni la percentuale tace ma il grafico c\'e\'',
      !(await inizio.p.$('.hero-spese .delta')) && !!(await inizio.p.$('#spark-wrap .ritmo-card')));
    await inizio.ctx.close();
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

// shared.js — Componenti UI riutilizzabili (bottom sheet, righe, selettori).

import { iconaCategoria } from '../services/iconeService.js';
import { escapeHtml, fmtEUR, fmtVar, fmtDataEstesa, todayISO, conta, fmtTacca, fmtNum, scalaTonda } from '../core/utils.js';
import { allineaAspetto } from '../services/aspettoService.js';
import { iconaTipo } from '../core/icons.js';
import { listaMacro, categorieDi, sottocategorieDi } from '../services/categorieService.js';
import { eContoFondo, contributiBusteFino } from '../services/fondoPensioneService.js';
import { TIPOLOGIE, MACRO_INVESTIMENTI } from '../services/strumentiService.js';
import { importaBackup, caricaXlsx } from '../services/excelService.js';
import { importaJSON } from '../services/backupService.js';
import { state } from '../core/store.js';
import { safeWrite } from '../core/db.js';
import { sincronizzaPrestiti } from '../services/prestitiService.js';
import { contoPrincipale } from '../services/contiService.js';
import { sottotitoloMovimento, deleteMovimento } from '../services/movimentiService.js';
import { toast } from '../core/utils.js';
import { navigate } from '../core/router.js';

// Scelta della tipologia di uno strumento (ETF, Fondi, Azioni…): pulsanti a scelta
// singola. agganciaSceltaTipologia ritorna una funzione che legge la scelta.
export const sceltaTipologiaHTML = (attuale = '') => `
  <label class="meta">Tipologia</label>
  <div class="chip-row" style="flex-wrap:wrap;margin:6px 0 12px" role="radiogroup" aria-label="Tipologia">
    ${TIPOLOGIE.map(t => `<button type="button" class="chip ${t === attuale ? 'on' : ''}" data-tipologia="${escapeHtml(t)}" role="radio" aria-checked="${t === attuale}">${escapeHtml(t)}</button>`).join('')}
  </div>`;
export const agganciaSceltaTipologia = (body, attuale = '') => {
  let scelta = attuale;
  body.querySelectorAll('[data-tipologia]').forEach(el => el.addEventListener('click', () => {
    scelta = el.dataset.tipologia;
    body.querySelectorAll('[data-tipologia]').forEach(x => { x.classList.toggle('on', x === el); x.setAttribute('aria-checked', String(x === el)); });
  }));
  return () => scelta;
};

// Riga "Contributi dalle buste paga" sotto il conto del fondo pensione (Conti,
// Investimenti, dettaglio): porta alla pagina Fondo pensione. Vuota per gli altri conti.
export const rigaContributiFondoHTML = (conto, stile = 'padding-left:16px') => eContoFondo(conto) ? `
  <div class="conto-riga strumento-riga" data-fondo-buste="1" style="${stile}">
    <div class="conto-nome u-c-txtm2">Contributi dalle buste paga<div class="meta u-fs-11_5 u-mt-2">TFR e quote · da Stipendi</div></div>
    <div class="conto-saldo num u-c-txtm2">${fmtEUR(contributiBusteFino())}</div>
    <div class="conto-chev">›</div>
  </div>` : '';

// Riga "+4% vs 2025" sotto un numero: verde se la direzione e' quella buona, rosso se no,
// grigio se non e' cambiato niente. Vuota senza un confronto onesto (v null).
export const deltaKpiHTML = (v, contro, salireBene = false) => {
  if (v == null) return '';
  const n = Math.round(v);
  const cls = n === 0 ? '' : (n > 0) === salireBene ? 'bene' : 'male';
  return `<div class="d ${cls}">${fmtVar(n)} vs ${contro}</div>`;
};

// --- Barra di schede sotto l'header (Spese, Movimenti, Analisi): una sola, uguale ovunque ---
export const PERIODI = [['settimana', 'Settimana'], ['mese', 'Mese'], ['anno', 'Anno']];
// Linee di riferimento dietro alle barre (3.92): `scala` da scalaTonda, alta `alt` px. La
// griglia tiene lo spazio fino alla linea piu' alta, anche se nessuna barra ci arriva.
export const grigliaBarreHTML = ({ passo, valori, max }, alt) => {
  return `<div class="griglia-alt" style="height:${alt + 27}px"></div><div class="griglia" aria-hidden="true">${valori.map(v =>
    `<i style="bottom:${Math.round(v / max * alt)}px"><b class="num">${fmtTacca(v, passo)}</b></i>`).join('')}</div>`;
};

// Colonne per anno con lo zero dentro la scala (anche valori negativi) e, se c'e', la linea
// dell'obiettivo: Andamento, Bilancio, Bisogni (4.0: prima erano tre disegni diversi).
// `dati`: [{ anno, valore }] dal piu' vecchio; `sel` l'anno acceso (l'ultimo se manca); con
// `tocco` ogni colonna porta data-anno e una zona di tocco alta quanto il grafico.
export const colonneAnniHTML = (dati, { testo, esteso = testo, obiettivo = null, nomeObiettivo = '', etichetta, sel = null, tocco = false }) => {
  if (dati.length < 2) return '';
  const W = 320, H = 164, top = 18, bottom = 22, left = 28;
  const vals = dati.map(k => k.valore);
  const rif = scalaTonda(Math.min(0, ...vals), Math.max(...vals, obiettivo || 0) || 1);
  const { min, max } = rif;
  const y = (v) => top + (max - v) / (max - min) * (H - top - bottom);
  const passo = (W - left) / dati.length;
  const larg = Math.max(4, Math.min(22, passo - 4));
  const testi = dati.map(k => testo(k.valore));
  const tuttiValori = Math.max(...testi.map(t => t.length)) * 6.4 <= passo;
  const acceso = sel ?? dati[dati.length - 1].anno;
  const barre = dati.map((k, i) => {
    const x = left + i * passo + (passo - larg) / 2, y0 = y(0), y1 = y(k.valore), su = k.anno === acceso;
    return `<g ${tocco ? `data-anno="${k.anno}" class="kpi-g" role="button"` : ''}><title>${k.anno}: ${esteso(k.valore)}</title>
      ${tocco ? `<rect x="${left + i * passo}" y="0" width="${passo}" height="${H}" fill="transparent"/>` : ''}
      <rect x="${x}" y="${Math.min(y0, y1)}" width="${larg}" height="${Math.max(1, Math.abs(y0 - y1))}" rx="4" class="kpi-col ${su ? 'on' : ''}"/>
      <text x="${x + larg / 2}" y="${H - 6}" text-anchor="middle" class="kpi-ax">'${String(k.anno).slice(2)}</text>
      </g>`;
  }).join('');
  // sopra a tutto: prima il tratteggio dell'obiettivo (dietro alle barre non si vedeva), poi i valori
  const valori = dati.map((k, i) => (k.anno === acceso || tuttiValori
    ? `<text x="${left + i * passo + passo / 2}" y="${Math.min(y(0), y(k.valore)) - 5}" text-anchor="middle" class="${k.anno === acceso ? 'kpi-lab' : 'kpi-ax'}">${testi[i]}</text>` : '')).join('');
  const griglia = rif.valori.map(v => (v === 0 ? '' : `<line x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="kpi-base"/>`)
    + `<text x="${left - 6}" y="${y(v) + 4}" text-anchor="end" class="kpi-ax">${fmtTacca(v, rif.passo)}</text>`).join('');
  const linea = obiettivo != null && obiettivo <= max
    ? `<line x1="${left}" x2="${W}" y1="${y(obiettivo)}" y2="${y(obiettivo)}" class="kpi-obj"/>` : '';
  return `${linea ? `<div class="elegend"><span><i class="tratto"></i>${nomeObiettivo}</span></div>` : ''}<svg class="kpi-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(etichetta)}">
    ${griglia}<line x1="${left}" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="kpi-base"/>${barre}${linea}${valori}</svg>`;
};

// Elenchi lunghi divisi in gruppi che si aprono (mesi nei Movimenti; dalla 4.0 anni nello
// storico di buste e bollette): le righe di un gruppo chiuso non si disegnano.
export const testaGruppoHTML = ({ chiave, titolo, n, valore = '' }, aperto) => `<div class="mese-head ${aperto ? 'on' : ''}" data-mese="${chiave}" role="button" aria-expanded="${aperto}">
        <i>›</i><span>${titolo}</span><span class="meta">${fmtNum(n)}</span>
        ${valore ? `<b class="num">${valore}</b>` : ''}</div>`;
export const gruppiHTML = (gruppi, aperti) => gruppi.map(g => `${testaGruppoHTML(g, aperti.has(g.chiave))}
      <div data-corpo="${g.chiave}">${aperti.has(g.chiave) ? g.corpo() : ''}</div>`).join('');
// `dopo(corpo)`: aggancia i tocchi alle righe appena disegnate
export const agganciaGruppi = (root, gruppi, aperti, dopo) => root.querySelectorAll('[data-mese]').forEach(h => h.addEventListener('click', () => {
  const g = gruppi.find(x => x.chiave === h.dataset.mese), aperto = !aperti.has(g.chiave);
  if (aperto) aperti.add(g.chiave); else aperti.delete(g.chiave);
  h.classList.toggle('on', aperto);
  h.setAttribute('aria-expanded', aperto);
  const corpo = root.querySelector(`[data-corpo="${g.chiave}"]`);
  corpo.innerHTML = aperto ? g.corpo() : '';
  if (aperto) dopo(corpo);
}));

export const barraSchedeHTML = (voci, attiva) => `<div class="barra-schede" role="tablist">${voci.map(([t, n]) =>
  `<button data-t="${t}" role="tab" aria-selected="${t === attiva}" class="${t === attiva ? 'on' : ''}">${n}</button>`).join('')}</div>`;
export const agganciaSchede = (root, onScelta) => root.querySelectorAll('.barra-schede button').forEach(b =>
  b.addEventListener('click', () => onScelta(b.dataset.t)));

// --- Bottom sheet generico ---
export const apriSheet = (titolo, contenutoHTML, onMount, onClose) => {
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet">
    <div class="sheet-head"><h3>${escapeHtml(titolo)}</h3><button class="sheet-close" aria-label="Chiudi">✕</button></div>
    <div class="sheet-body">${contenutoHTML}</div>
  </div>`;
  document.body.appendChild(bg);
  // cambiando pagina (indietro, swipe) la scheda si chiude: prima restava sopra alla nuova
  const qui = location.hash;
  const seCambia = () => { if (location.hash !== qui) chiudi(); };
  window.addEventListener('hashchange', seCambia);
  const chiudi = () => { window.removeEventListener('hashchange', seCambia); bg.remove(); if (onClose) { const f = onClose; onClose = null; f(); } };
  bg.addEventListener('click', (e) => { if (e.target === bg) chiudi(); });
  bg.querySelector('.sheet-close').addEventListener('click', chiudi);
  if (onMount) onMount(bg.querySelector('.sheet-body'), chiudi);
  return chiudi;
};

// ─────────────────────────────────────────────────────────────────────────────
// conferma — sostituto brandizzato di confirm(). Ritorna Promise<bool>.
// I dialog nativi bloccano il thread e su iOS standalone mostrano "localhost
// dice...", rompendo l'estetica curata dell'app. Questo usa lo stesso sheet
// del resto dell'interfaccia. Chiusura via X o sfondo = annulla (false).
//
// Uso:  if (!(await conferma('Eliminare il conto?', { danger: true }))) return;
// ─────────────────────────────────────────────────────────────────────────────
export const conferma = (messaggio, { titolo = 'Conferma', ok = 'Conferma', annulla = 'Annulla', danger = false } = {}) =>
  new Promise((resolve) => {
    let risposto = false;
    const rispondi = (val, chiudi) => { if (risposto) return; risposto = true; resolve(val); if (chiudi) chiudi(); };
    apriSheet(titolo, `
      <p class="conferma-testo">${escapeHtml(messaggio)}</p>
      <div class="btn-row">
        <button class="btn btn-secondary" id="cf-no">${escapeHtml(annulla)}</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="cf-si">${escapeHtml(ok)}</button>
      </div>
    `, (body, chiudi) => {
      body.querySelector('#cf-si').addEventListener('click', () => rispondi(true, chiudi));
      body.querySelector('#cf-no').addEventListener('click', () => rispondi(false, chiudi));
    }, () => rispondi(false));   // X o tap sullo sfondo = annulla
  });

// Eliminare un movimento: la stessa domanda ovunque. true se e' stato eliminato davvero.
export const eliminaMovimento = async (id) => {
  if (!(await conferma('Eliminare questo movimento?', { danger: true, ok: 'Elimina' }))) return false;
  const ok = await safeWrite(() => deleteMovimento(id), 'Movimento non eliminato');
  if (ok) toast('Movimento eliminato');
  return ok;
};

// --- Scelta secca da un elenco: voci [valore, etichetta, numero?]; si applica e chiude ---
export const apriElenco = (titolo, voci, scelto, onScelta) => apriSheet(titolo, voci.length ? `<div class="card menu">${voci.map(([v, t, n]) =>
  `<button type="button" class="menu-riga" data-val="${escapeHtml(v)}" aria-pressed="${scelto === v}"><span class="mt">${escapeHtml(t)}</span>${n ? `<span class="mc num">${fmtNum(n)}</span>` : ''}${scelto === v ? '<span class="elenco-si">✓</span>' : ''}</button>`).join('')}</div>`
  : '<div class="empty">Nessuna voce</div>', (body, chiudi) =>
  body.querySelectorAll('[data-val]').forEach(b => b.addEventListener('click', () => { chiudi(); onScelta(b.dataset.val); })));

// --- Riga movimento (usata in liste e ricerca) ---
export const rigaMovimentoHTML = (m) => {
  const segno = m.tipo === 'spesa' ? '−' : m.tipo === 'entrata' ? '+' : '⇄ ';
  const cls = m.tipo === 'spesa' ? 'sp' : m.tipo === 'entrata' ? 'en' : 'tr';
  const icona = m.macro ? iconaCategoria(m.macro, m.cat, m.sub) : iconaTipo(m.tipo);
  const sotto = sottotitoloMovimento(m, contoPrincipale()?.nome);
  return `
    <div class="mov" data-mov="${m.id}">
      <div class="ic">${icona}</div>
      <div class="body">
        <div class="d1">${escapeHtml(m.desc || sotto)}</div>
        <div class="d2">${escapeHtml(sotto)}</div>
      </div>
      <div class="amt ${cls} num">${segno}${fmtEUR(m.imp)}</div>
    </div>`;
};

// Griglia di icone delle categorie: una sola per la scelta, Analisi e la gestione (3.95).
// `attr(nome)`: attributi del riquadro; `dentro`: { macro, cat } se i nomi non sono gruppi.
export const grigliaCategorieHTML = (nomi, attr, { sel = '', dentro = {}, coda = '' } = {}) => `<div class="cat-grid compatta tre">${nomi.map(n =>
  `<div class="cat-cell ${n === sel ? 'sel' : ''}" ${attr(n)}><div class="ci">${dentro.cat ? iconaCategoria(dentro.macro, dentro.cat, n) : dentro.macro ? iconaCategoria(dentro.macro, n) : iconaCategoria(n)}</div><span>${escapeHtml(n)}</span></div>`).join('')}${coda}</div>`;

// --- Selettore categoria a griglia di icone (macro -> cat -> sub) ---
// onSelect riceve { macro, cat, sub }. Si vede UN livello per volta: quelli gia' scelti stanno
// in righe sopra, e toccandole si cambiano. `attuale` (4.9): la categoria di adesso, da cui si
// parte; aggiungere la sottocategoria a una spesa e' un tocco solo, non tutta la scelta da capo.
export const apriSelettoreCategoria = (onSelect, attuale = {}) => {
  // gli investimenti non si classificano a mano: si registrano come trasferimento
  // verso un conto di investimento e prendono la categoria dal loro strumento
  const macros = listaMacro().filter(m => m !== MACRO_INVESTIMENTI);
  const voci = (tipo) => (tipo === 'macro' ? macros : tipo === 'cat' ? categorieDi(sel.macro) : sottocategorieDi(sel.macro, sel.cat));
  // una categoria che non esiste piu' non si puo' ritrovare: si riparte dall'ultimo livello buono
  let sel = { macro: '', cat: '', sub: '' };
  if (macros.includes(attuale.macro)) sel.macro = attuale.macro;
  if (sel.macro && voci('cat').includes(attuale.cat)) sel.cat = attuale.cat;
  if (sel.cat && voci('sub').includes(attuale.sub)) sel.sub = attuale.sub;
  let livello = !sel.macro || !voci('cat').length ? 'macro' : !sel.cat || !voci('sub').length ? 'cat' : 'sub';

  const render = (body, chiudi) => {
    const fine = () => { chiudi(); onSelect(sel); };
    const dentro = livello === 'macro' ? {} : livello === 'cat' ? { macro: sel.macro } : { macro: sel.macro, cat: sel.cat };
    const scelta = (tipo, nome, icona) => `<button type="button" class="menu-riga" data-livello="${tipo}">${icona}<span class="mt">${escapeHtml(nome)}</span><span class="mc">Cambia</span></button>`;
    const sopra = [livello !== 'macro' && scelta('macro', sel.macro, iconaCategoria(sel.macro)), livello === 'sub' && scelta('cat', sel.cat, iconaCategoria(sel.macro, sel.cat))].filter(Boolean);
    body.innerHTML = `
      ${sopra.length ? `<div class="card menu">${sopra.join('')}</div>` : ''}
      <div class="section-lbl">${{ macro: 'Macrocategoria', cat: 'Categoria', sub: 'Sottocategoria (opzionale)' }[livello]}</div>
      ${grigliaCategorieHTML(voci(livello), it => `data-tipo="${livello}" data-val="${escapeHtml(it)}"`, { sel: sel[livello], dentro })}
      <button class="btn btn-primary u-mt-18" id="conferma-cat">${sel.macro ? 'Conferma' : 'Scegli una macrocategoria'}</button>
    `;
    body.closest('.sheet').scrollTop = 0;
    body.querySelectorAll('[data-livello]').forEach(b => b.addEventListener('click', () => { livello = b.dataset.livello; render(body, chiudi); }));

    body.querySelectorAll('.cat-cell').forEach(cell => cell.addEventListener('click', () => {
      const val = cell.dataset.val;
      if (livello === 'sub') {
        // ritoccare quella gia' scelta la toglie; un'altra e' la scelta completa
        if (sel.sub === val) { sel = { ...sel, sub: '' }; render(body, chiudi); return; }
        sel = { ...sel, sub: val };
        fine(); return;
      }
      // la stessa di prima: si va avanti tenendo quello che c'e' sotto
      if (sel[livello] !== val) sel = livello === 'macro' ? { macro: val, cat: '', sub: '' } : { ...sel, cat: val, sub: '' };
      const sotto = livello === 'macro' ? 'cat' : 'sub';
      if (!voci(sotto).length) { fine(); return; }   // niente sotto: la scelta e' gia' completa
      livello = sotto;
      render(body, chiudi);
    }));

    body.querySelector('#conferma-cat').addEventListener('click', () => { if (sel.macro) fine(); });
  };

  apriSheet('Scegli categoria', '', render);
};

// --- Helper delta: confronta valore vs riferimento, ritorna { testo, classe } ---
export const calcolaDelta = (valore, riferimento, invertiColore = false) => {
  if (!riferimento || riferimento === 0) return null;
  const pct = Math.round(((valore - riferimento) / riferimento) * 100);
  if (Math.abs(pct) < 3) return { testo: 'in linea col solito', classe: 'flat' };
  const su = pct > 0;
  // per le spese, "su" è peggio (rosso); invertiColore per casi dove su è meglio
  const peggio = invertiColore ? !su : su;
  return {
    testo: `${fmtVar(pct)} vs mese tipico`,
    classe: peggio ? 'worse' : 'better',
  };
};

// --- Selettore data NATIVO iOS ---
// Usa <input type="date"> del sistema: ruote fluide, giorni corretti per ogni mese,
// scorrimento in entrambi i versi. Molto meglio di una ruota custom.
// Ritorna la data scelta (ISO) via callback onChange.
export const apriDataNativa = (dataAttuale, onChange) => {
  // crea un input date invisibile e lo attiva: iOS mostra il suo picker nativo
  const inp = document.createElement('input');
  inp.type = 'date';
  inp.value = dataAttuale || todayISO();
  inp.style.position = 'fixed';
  inp.style.opacity = '0';
  inp.style.left = '-9999px';
  document.body.appendChild(inp);
  inp.addEventListener('change', () => { if (inp.value) onChange(inp.value); inp.remove(); });
  inp.addEventListener('blur', () => setTimeout(() => inp.remove(), 300));
  // showPicker() è il modo moderno; fallback su focus/click
  try { inp.showPicker(); } catch (e) { inp.focus(); inp.click(); }
};

// Riga data che apre il picker nativo al tocco (helper per i form)
export const rigaDataNativa = (labelData, dataISO, containerEl, onChange) => {
  containerEl.addEventListener('click', () => apriDataNativa(dataISO, onChange));
};

// --- Tastierino numerico riutilizzabile ---
// Monta un tastierino nel container e chiama onChange(stringaImporto) a ogni tasto.
// onDone() quando si preme OK. Da usare in tutte le maschere con importi.
export const montaTastierino = (container, valoreIniziale, onChange, onDone) => {
  let str = valoreIniziale || '0';
  const tasti = ['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', '00'];
  container.innerHTML = `<div class="numpad numpad-inline">
    ${tasti.map(t => `<button type="button" data-k="${t}">${t}</button>`).join('')
      .replace('<button type="button" data-k="9">9</button>', '<button type="button" data-k="9">9</button><button type="button" class="sub" data-k="C">C</button>')
      .replace('<button type="button" data-k="6">6</button>', '<button type="button" data-k="6">6</button><button type="button" class="sub" data-k="back">⌫</button>')
      .replace('<button type="button" data-k="3">3</button>', '<button type="button" data-k="3">3</button><button type="button" class="ok" data-k="ok" style="grid-row:span 2">OK</button>')}
  </div>`;
  container.querySelectorAll('.numpad button').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.k;
    if (k === 'C') str = '0';
    else if (k === 'back') str = str.length > 1 ? str.slice(0, -1) : '0';
    else if (k === 'ok') { container.innerHTML = ''; if (onDone) onDone(str); return; }
    else if (k === ',') { if (!str.includes(',')) str += ','; }
    else { str = str === '0' ? k : str + k; }
    onChange(str);
  }));
};

// --- Swipe INDIETRO (solo nei drill di categoria): trascina verso destra per
// risalire di un livello. Nessun altro gesto: la navigazione è a tap.
// IDEMPOTENTE: listener attaccati una volta sola, callback aggiornabile.
export const abilitaSwipeIndietro = (el, onBack) => {
  el._swipeBackCb = onBack;
  el.dataset.swipeIndietro = '1';   // lo swipe dal bordo del router lascia fare a questa pagina
  if (el._swipeBackAttivo) return;
  el._swipeBackAttivo = true;
  let x0 = null, y0 = null;
  el.addEventListener('touchstart', (e) => {
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    x0 = y0 = null;
    if (dx < 80 || Math.abs(dy) > dx * 0.6) return;   // solo destra, deciso, non verticale
    if (el._swipeBackCb) el._swipeBackCb();   // il router la azzera a ogni cambio di pagina
  }, { passive: true });
};

// RIPRISTINO DA UN FILE DI BACKUP (.json o .xlsx). Unico flusso, usato da Impostazioni
// e dal benvenuto ad app vuota (dalla 3.66 i dati arrivano SOLO dal backup). Chiede
// conferma solo se c'e' qualcosa da sostituire. Ritorna true se il ripristino e' fatto.
export const ripristinaDaFile = async (file) => {
  if (!file) return false;
  if (state.movimenti.length && !(await conferma('Il ripristino SOSTITUISCE i dati attuali con quelli presenti nel backup. Continuare?', { titolo: 'Ripristino backup', ok: 'Ripristina', danger: true }))) return false;
  // solo gli elenchi che qui avevano davvero qualcosa (su un telefono nuovo: nessuno)
  const pieni = new Set(Object.keys(state).filter(k => Array.isArray(state[k]) && state[k].length));
  if (state.mutuo) pieni.add('mutuo');
  try {
    const isJSON = file.name.toLowerCase().endsWith('.json');
    if (!isJSON) {
      try { await caricaXlsx(); } catch { toast('Per i file Excel serve la connessione la prima volta. Usa un backup .json.'); return false; }
    }
    const r = isJSON ? await importaJSON(file) : await importaBackup(file);
    let msg = `Ripristinati ${conta(r.movimenti, 'movimento', 'movimenti')}`;
    if (r.preservati && r.preservati.length) {
      const nomi = { mutuo: 'mutuo', finanziamenti: 'finanziamenti', ricorrenti: 'ricorrenti', eventiMutuo: 'eventi', tag: 'tag' };
      const lista = r.preservati.filter(s => pieni.has(s)).map(s => nomi[s] || s);
      if (lista.length) msg += ` · ${lista.join(', ')} mantenuti dal dispositivo`;
    }
    // le ricorrenze dei prestiti seguono subito il piano, senza aspettare il prossimo avvio
    try { await sincronizzaPrestiti(); } catch (e) { console.error('Allineamento prestiti non riuscito:', e); }
    await allineaAspetto();
    toast(msg);
    navigate('spese');
    return true;
  } catch (e) { console.error('Errore import:', e); toast('Errore import: ' + (e.message || e)); return false; }
};

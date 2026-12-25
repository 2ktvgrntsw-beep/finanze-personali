// utils.js — Funzioni di utilità pure, riusabili in tutta l'app.

// --- ID ---
let _counter = 0;
export const uid = () => 'x' + Date.now().toString(36) + (_counter++).toString(36) + Math.random().toString(36).slice(2, 6);

// --- Numeri ---
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Numeri all'italiana: punto per le migliaia, virgola per i decimali. NON Intl: il
// formato 'it-IT' non mette il punto sotto i 10.000 (scriveva "1234,56 €" accanto a
// "12.345,67 €"), e l'opzione che lo forza non c'e' su tutti gli iPhone.
export const fmtNum = (n, decimali = 0) => {
  const v = Number(n) || 0;
  const [int, dec] = Math.abs(v).toFixed(decimali).split('.');
  const segno = v < 0 && Number(Math.abs(v).toFixed(decimali)) !== 0 ? '−' : '';
  return segno + int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec ? ',' + dec : '');
};

export const fmtEUR = (n) => fmtNum(n, 2) + '\u00a0€';

// Importi gia' interi (i 730 sono all'euro): niente ",00" che non dice nulla.
export const fmtEURint = (n) => (Number.isInteger(round2(Number(n) || 0)) ? fmtNum(n, 0) + '\u00a0€' : fmtEUR(n));

// Versione compatta senza decimali per numeri grandi (es. card patrimonio): 1.247 €
export const fmtEUR0 = (n) => fmtNum(Math.round(Number(n) || 0), 0) + '\u00a0€';

// Importo corto per i grafici, dove quello intero non ci sta: 940, "2,4k", "34k", "1,2M"
export const fmtCorto = (n) => {
  const v = Number(n) || 0, a = Math.abs(v);
  if (a < 999.5) return fmtNum(v);
  const [q, u] = a < 999500 ? [v / 1000, 'k'] : [v / 1e6, 'M'];
  return fmtNum(q, Math.abs(q) < 9.95 && Math.round(Math.abs(q) * 10) % 10 ? 1 : 0) + u;
};

// LINEE DI RIFERIMENTO dei grafici (3.92): valori tondi (passo 1, 2 o 5 × 10^n) fra min e
// max, circa `n`. Unica regola per curve, barre, KPI e ritmo.
export const tacche = (min, max, n = 4) => {
  const grezzo = Math.max((max - min) / n, 1e-6), pot = 10 ** Math.floor(Math.log10(grezzo)), f = grezzo / pot;
  const passo = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pot;
  const valori = [];
  for (let k = Math.ceil(min / passo - 1e-6); k <= max / passo + 1e-6; k++) valori.push(Number((k * passo).toFixed(6)) + 0);
  return { passo, valori };
};
// La scala di un grafico: da una linea tonda sotto ai dati a una sopra, cosi' c'e' sempre
// una linea che chiude in alto (3.93; prima l'ultima restava sotto alla barra piu' alta).
export const scalaTonda = (min, max, n = 4) => {
  if (max === min) { const d = Math.abs(max) * 0.1 || 1; max += d; if (min) min -= d; }
  const { passo } = tacche(min, max, n);
  const k0 = Math.floor(min / passo + 1e-6), k1 = Math.ceil(max / passo - 1e-6);
  const valori = Array.from({ length: k1 - k0 + 1 }, (_, i) => Number(((k0 + i) * passo).toFixed(6)) + 0);
  return { passo, valori, min: valori[0], max: valori.at(-1) };
};
// Il valore di una linea, coi decimali che servono al passo: mai due linee con lo stesso numero
export const fmtTacca = (v, passo) => {
  const dec = (p) => Math.max(0, -Math.floor(Math.log10(p) + 1e-9));
  if (v === 0) return '0';
  if (Math.abs(v) < 1000 || passo < 100) return fmtNum(v, dec(passo));
  const [d, u] = Math.abs(v) < 1e6 || passo < 1e4 ? [1000, 'k'] : [1e6, 'M'];
  return fmtNum(v / d, Number.isInteger(v / d) ? 0 : dec(passo / d)) + u;
};

// Parti intere che sommano ESATTAMENTE al totale arrotondato: chi ha la parte decimale piu'
// alta prende l'unita' che avanza. Senza, 85,6 + 94,6 + 66,8 = 247 diventava 86 + 95 + 67 = 248.
export const partiIntere = (parti, tot) => {
  const somma = parti.reduce((t, v) => t + v, 0), meta = Math.round(tot);
  if (!somma) return parti.map(() => 0);
  const esatte = parti.map(v => v / somma * meta), out = esatte.map(Math.floor);
  const ordine = esatte.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]);
  for (let i = 0, resto = meta - out.reduce((t, v) => t + v, 0); i < resto; i++) out[ordine[i][1]]++;
  return out;
};

// "1 bolletta", "5 bollette", "1.234 movimenti": mai "1 bollette"
export const conta = (n, uno, molti) => `${fmtNum(n)} ${Number(n) === 1 ? uno : molti}`;

export const fmtPct = (n) => (Math.round((Number(n) || 0) * 10) / 10).toString().replace('.', ',').replace('-', '−') + '%';

// Variazione col segno, sempre cosi': "+12%", "−8%", "0%" (il meno vero, non il trattino)
export const fmtVar = (n) => (Math.round(n) > 0 ? '+' : '') + fmtNum(Math.round(n)) + '%';

// --- Date ---
// Parser SEMPRE europeo (gg/mm/aaaa): nessuna ambiguità con il formato USA.
export const parseDataEU = (v) => {
  if (!v) return todayISO();
  if (v instanceof Date) return isNaN(v) ? todayISO() : toISO(v);
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);           // già ISO
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);  // gg/mm/aaaa
  if (m) {
    const g = m[1].padStart(2, '0'), mm = m[2].padStart(2, '0');
    const aa = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${aa}-${mm}-${g}`;
  }
  const d = new Date(s);
  return isNaN(d) ? todayISO() : toISO(d);
};

// SEMPRE questa, mai d.toISOString(): toISOString converte in UTC, e in Italia
// (UTC+1/+2) la mezzanotte locale cade nel GIORNO PRIMA. Il primo del mese diventa
// l'ultimo del mese precedente, e una data inserita all'una di notte torna indietro
// di un giorno. Qui si legge l'ora locale, che e' quella che intende chi usa l'app.
export const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayISO = () => toISO(new Date());
export const toAnnomese = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const oggiAnnomese = () => toAnnomese(new Date());

const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const GIORNI = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

export const nomeMese = (m) => MESI[m] || '';
export const fmtData = (iso) => { const [a, m, g] = iso.split('-'); return `${parseInt(g)} ${MESI[parseInt(m) - 1]} ${a}`; };
// "28 dic" e "ago 2027" (mese abbreviato in minuscolo)
export const fmtGiornoMese = (iso) => `${parseInt(iso.slice(8, 10), 10)} ${MESI[parseInt(iso.slice(5, 7), 10) - 1].slice(0, 3).toLowerCase()}`;
export const fmtMeseAnno = (iso) => `${MESI[parseInt(iso.slice(5, 7), 10) - 1].slice(0, 3).toLowerCase()} ${iso.slice(0, 4)}`;
export const fmtDataBreve = (iso) => { const [a, m, g] = iso.split('-'); return `${parseInt(g)}/${m}`; };
export const fmtDataEstesa = (iso) => {
  const d = new Date(iso + 'T00:00:00');
  return `${GIORNI[d.getDay()]} ${parseInt(iso.split('-')[2])} ${MESI[d.getMonth()]}`;
};

// Come fmtDataEstesa ma CON l'anno ("Lun 6 Lug '24"): per le liste che spaziano
// su più anni (ricerca, bulk tag), dove senza anno le date sono ambigue.
export const fmtDataEstesaAnno = (iso) => {
  const d = new Date(iso + 'T00:00:00');
  return `${GIORNI[d.getDay()]} ${parseInt(iso.split('-')[2])} ${MESI[d.getMonth()]} '${iso.slice(2, 4)}`;
};
export const annomese = (iso) => iso.slice(0, 7);            // '2026-06'
export const annoDi = (iso) => iso.slice(0, 4);

// --- HTML ---
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// --- Toast ---
let _toastTimer = null;
export const toast = (msg) => {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
};

// --- Varie ---
export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export const gruppoPer = (arr, keyFn) => arr.reduce((acc, x) => { const k = keyFn(x); (acc[k] = acc[k] || []).push(x); return acc; }, {});

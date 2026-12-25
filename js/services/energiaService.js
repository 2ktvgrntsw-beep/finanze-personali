// energiaService.js — Logica di dominio della sezione Energia.
// Separata dalla presentazione (come gli altri service): calcola KPI, aggregazioni
// per anno, ripartizione fasce, serie prezzo. Il componente energia.js la consuma.

import { state, refreshAll } from '../core/store.js';
import { round2, partiIntere } from '../core/utils.js';
import { dbBulkPut, dbAdd, dbDelete } from '../core/db.js';

// i prezzi €/kWh hanno bisogno del terzo decimale (a due: 0,234 diventava 0,230)
const round3 = (v) => Math.round(v * 1000) / 1000;

// Tutte le bollette ordinate dalla più recente alla più vecchia.
export const bolletteOrdinate = () => state.bollette.slice().sort((a, b) => (b.al || '').localeCompare(a.al || ''));

// Solo le bollette complete (con consumo e totale validi), ordinate.
export const bolletteComplete = () => bolletteOrdinate().filter(b => b.completa && b.kwhTot > 0 && b.totale != null);

// L'ultima bolletta completa (per l'hero).
export const ultimaBolletta = () => bolletteComplete()[0] || null;

// KPI derivati da una singola bolletta.
export const kpiBolletta = (b) => {
  if (!b || !b.kwhTot) return null;
  return {
    eurKwh: round3(b.totale / b.kwhTot),          // prezzo medio "tutto compreso"
    eurGiorno: b.giorni ? round2(b.totale / b.giorni) : null,
    materiaKwh: b.materia != null ? round3(b.materia / b.kwhTot) : null,  // prezzo su cui incidi
  };
};

// MESE PER MESE (3.82). Le bollette sono bimestrali e possono stare a cavallo di due
// anni: assegnarle per intero all'anno di fine periodo spostava il dicembre di un anno
// nel successivo (e il totale dell'anno non tornava con la somma dei suoi mesi). Qui ogni
// bolletta e' ripartita sui mesi che copre; anno, confronti e grafici partono da qui.
const CAMPI_MESE = ['spesa', 'kwh', 'giorni', 'f1', 'f2', 'f3'];
let _cacheMesi = { boll: null, cons: null, mappa: null };
const _mesiEnergia = () => {
  if (_cacheMesi.boll === state.bollette && _cacheMesi.cons === state.consumiMensili) return _cacheMesi.mappa;
  const mappa = new Map();
  const di = (anno, mese) => {
    const k = `${anno}-${String(mese).padStart(2, '0')}`;
    if (!mappa.has(k)) {
      const r = { anno, mese };
      for (const c of [...CAMPI_MESE, ...VOCI_COSTO.map(v => v.k)]) r[c] = 0;
      mappa.set(k, r);
    }
    return mappa.get(k);
  };
  for (const b of bolletteComplete()) {
    for (const p of _pesiMesi(b)) {
      const r = di(p.anno, p.mese);
      r.spesa += b.totale * p.peso; r.kwh += b.kwhTot * p.peso; r.giorni += p.giorni;
      r.f1 += (b.kwhF1 || 0) * p.peso; r.f2 += (b.kwhF2 || 0) * p.peso; r.f3 += (b.kwhF3 || 0) * p.peso;
      for (const { k } of VOCI_COSTO) r[k] += _voceDi(b, k) * p.peso;
    }
  }
  _cacheMesi = { boll: state.bollette, cons: state.consumiMensili, mappa };
  return mappa;
};
const _mesiDi = (anno) => [..._mesiEnergia().values()].filter(r => r.anno === String(anno)).sort((x, y) => x.mese - y.mese);

const _aggrega = (anno, mesi) => {
  if (!mesi.length) return null;
  const s = (c) => mesi.reduce((t, r) => t + r[c], 0);
  const spesa = s('spesa'), kwh = s('kwh'), giorni = s('giorni');
  const [f1, f2, f3] = partiIntere([s('f1'), s('f2'), s('f3')], kwh);
  return {
    anno: String(anno), mesi: mesi.map(r => r.mese),
    spesa: round2(spesa), consumo: Math.round(kwh),
    eurKwh: kwh ? round3(spesa / kwh) : 0,
    eurGiorno: giorni ? round2(spesa / giorni) : 0,
    fasce: { f1, f2, f3, tot: f1 + f2 + f3 },
  };
};

// Aggregato per un anno: spesa, consumo, prezzo medio, fasce.
export const aggregatoAnno = (anno) => _aggrega(anno, _mesiDi(anno));

// Elenco degli anni disponibili (dal più recente).
export const anniDisponibili = () => [...new Set([..._mesiEnergia().values()].map(r => r.anno))].sort((a, b) => b.localeCompare(a));

// Variazione percentuale sull'anno prima ('spesa'|'consumo'|'eurKwh'|'eurGiorno'), sempre
// a PARITA' DI MESI: un anno a novembre si confronta con gennaio-novembre. null se
// l'anno prima non ha tutti quei mesi (es. il primo anno, partito a meta').
export const variazioneAnno = (anno, campo) => {
  const mesi = _mesiDi(anno);
  const prima = _mesiDi(Number(anno) - 1).filter(r => mesi.some(m => m.mese === r.mese));
  if (!mesi.length || prima.length < mesi.length) return null;
  const cur = _aggrega(anno, mesi), prev = _aggrega(Number(anno) - 1, prima);
  if (!prev[campo]) return null;
  return round2(((cur[campo] - prev[campo]) / prev[campo]) * 100);
};

// Serie temporale del prezzo (per la spike-line). tipo: 'materia' | 'totale'.
// Ritorna [{ label, valore, fornitore }] dalla più vecchia alla più recente.
// FILTRO OUTLIER: le bollette anomale (es. un'attivazione di pochi giorni con
// conguagli, a un prezzo per kWh molte volte la mediana) schiaccerebbero tutto il
// grafico rendendolo illeggibile. Escludo i punti oltre 3× la mediana: un picco di
// mercato vero resta ben visibile, l'anomalia amministrativa no.
export const seriePrezzo = (tipo = 'materia') => {
  const boll = bolletteComplete().slice().reverse();  // cronologico
  const out = [];
  for (const b of boll) {
    let v = null;
    if (tipo === 'materia' && b.materia != null) v = b.materia / b.kwhTot;
    else if (tipo === 'totale') v = b.totale / b.kwhTot;
    if (v == null) continue;
    const [y, m] = b.al.split('-');
    out.push({ label: `${m}/${y.slice(2)}`, valore: round3(v), fornitore: b.fornitore });
  }
  if (out.length < 4) return out;
  const ordinati = out.map(p => p.valore).sort((a, b) => a - b);
  const mediana = ordinati[Math.floor(ordinati.length / 2)];
  return out.filter(p => p.valore <= mediana * 3);
};

// Ripartizione fasce media sulle ultime N bollette (per i riquadri).
export const ripartizioneFasce = (nUltime = 6) => {
  const boll = bolletteComplete().slice(0, nUltime);
  const f1 = boll.reduce((s, b) => s + (b.kwhF1 || 0), 0);
  const f2 = boll.reduce((s, b) => s + (b.kwhF2 || 0), 0);
  const f3 = boll.reduce((s, b) => s + (b.kwhF3 || 0), 0);
  const tot = f1 + f2 + f3 || 1;
  return {
    f1, f2, f3, tot,
    p1: Math.round(f1 / tot * 100), p2: Math.round(f2 / tot * 100), p3: Math.round(f3 / tot * 100),
  };
};

const _coloreVoce = (k) => VOCI_COSTO.find(v => v.k === k).colore;

// Composizione della spesa di una bolletta (per il dettaglio).
export const composizioneBolletta = (b) => {
  const altro = _altroDi(b);
  const voci = [
    { nome: 'Materia energia', val: b.materia, colore: _coloreVoce('materia') },
    { nome: 'Trasporto/contatore', val: b.trasporto, colore: _coloreVoce('trasporto') },
    { nome: 'IVA', val: b.iva, colore: _coloreVoce('iva') },
    { nome: 'Oneri di sistema', val: b.oneri, colore: _coloreVoce('oneri') },
    { nome: 'Accise', val: b.accise, colore: _coloreVoce('accise') },
    { nome: 'Canone TV', val: b.canone, colore: _coloreVoce('canone') },
    { nome: 'Altro/sconti', val: Math.abs(altro) >= 0.01 ? altro : null, colore: _coloreVoce('altro') },
  ].filter(v => v.val != null && v.val !== 0);
  const somma = voci.reduce((s, v) => s + Math.max(0, v.val), 0) || 1;
  return voci.map(v => ({ ...v, pct: Math.round(Math.max(0, v.val) / somma * 100) }));
};

// Statistiche globali (per eventuali insight).
export const statisticheGlobali = () => {
  const boll = bolletteComplete();
  return {
    nBollette: state.bollette.length,
    spesaTotale: round2(boll.reduce((s, b) => s + b.totale, 0)),
    consumoTotale: boll.reduce((s, b) => s + b.kwhTot, 0),
    fornitori: [...new Set(boll.map(b => b.fornitore))],
  };
};

const MESI3 = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
export const mese3 = (m) => MESI3[m - 1] || '';

// Trova una bolletta per id.
export const bollettaById = (id) => state.bollette.find(b => b.id === id) || null;

// Numero di giorni tra due date ISO (inclusivo del giorno finale).
export const giorniTra = (dal, al) => {
  const d1 = new Date(dal), d2 = new Date(al);
  return Math.round((d2 - d1) / 86400000) + 1;
};

// Costruisce l'oggetto bolletta normalizzato dai dati del form (per il salvataggio).
// I KPI (€/kWh ecc.) NON si salvano: sono derivati e ricalcolati dal service.
export const componiBolletta = (d, idEsistente) => {
  const kwhF1 = d.kwhF1 || 0, kwhF2 = d.kwhF2 || 0, kwhF3 = d.kwhF3 || 0;
  const kwhTot = d.tariffa === 'Monoraria' && d.kwhTot ? d.kwhTot : (kwhF1 + kwhF2 + kwhF3);
  return {
    id: idEsistente || `${d.dal}_MAN_${Date.now().toString(36)}`,
    numero: d.numero || null,
    dal: d.dal, al: d.al,
    giorni: giorniTra(d.dal, d.al),
    fornitore: d.fornitore, offerta: d.offerta || null, tariffa: d.tariffa || 'Bioraria',
    kwhTot, kwhF1, kwhF2, kwhF3,
    totale: round2(d.totale),
    materia: d.materia != null ? round2(d.materia) : null,
    trasporto: d.trasporto != null ? round2(d.trasporto) : null,
    oneri: d.oneri != null ? round2(d.oneri) : null,
    accise: d.accise != null ? round2(d.accise) : null,
    iva: d.iva != null ? round2(d.iva) : null,
    canone: d.canone != null ? round2(d.canone) : null,
    bonus: d.bonus != null ? round2(d.bonus) : null,
    altri: d.altri != null ? round2(d.altri) : null,
    completa: true,
    note: d.note || null,
    origine: 'manuale',
  };
};

// Salvataggio e cancellazione passano di qui, non da dbAdd/dbDelete nel componente:
// cancellare una bolletta precaricata deve anche impedire al seed di riproporla.
export const salvaBolletta = async (b) => { await dbAdd('bollette', b); await refreshAll(); };
export const eliminaBolletta = async (id) => {
  await dbDelete('bollette', id);
  await refreshAll();
};

// Elenco fornitori già usati (per l'autocompletamento nel form).
export const fornitoriUsati = () => [...new Set(state.bollette.map(b => b.fornitore).filter(Boolean))].sort();

// ─────────────────────────────────────────────────────────────────────────────
// Aggregazioni per la dashboard (grafici anno per anno, heatmap, fornitori)
// ─────────────────────────────────────────────────────────────────────────────

// Consumo per fasce ANNO PER ANNO (per le barre impilate della home).
// Ritorna [{ anno, f1, f2, f3, tot }] in ordine cronologico.
export const serieFasceAnnuale = () => {
  return anniDisponibili().slice().reverse().map(anno => {
    const agg = aggregatoAnno(anno);
    return { anno, f1: agg.fasce.f1, f2: agg.fasce.f2, f3: agg.fasce.f3, tot: agg.consumo };
  });
};

// Quanto pesa ogni mese dentro una bolletta. La bolletta non dice quanto e' costato
// ciascun mese, ma il costo segue il CONSUMO: quindi peso sui kWh reali di ogni mese e,
// solo se mancano, sui giorni. Ripartire a giorni un bimestre ottobre-novembre attribuiva
// a ottobre costi che erano di novembre, dove si consuma molto di piu'.
const _pesiMesi = (b) => {
  if (!b.dal || !b.al) return [];
  const d1 = new Date(b.dal + 'T00:00:00'), d2 = new Date(b.al + 'T00:00:00');
  const totGiorni = Math.round((d2 - d1) / 86400000) + 1;
  if (totGiorni <= 0) return [];
  const pezzi = [];
  let cur = new Date(d1);
  while (cur <= d2) {
    const anno = cur.getFullYear(), mese = cur.getMonth();
    const fineMese = new Date(anno, mese + 1, 0);
    const fine = fineMese < d2 ? fineMese : d2;
    const giorni = Math.round((fine - cur) / 86400000) + 1;
    const reale = state.consumiMensili.find(c => c.anno === anno && c.mese === mese + 1);
    pezzi.push({ anno: String(anno), mese: mese + 1, giorni, kwh: reale ? reale.kwh : null });
    cur = new Date(anno, mese + 1, 1);
  }
  const tuttiNoti = pezzi.every(p => p.kwh != null);
  const totKwh = pezzi.reduce((t, p) => t + (p.kwh || 0), 0);
  return pezzi.map(p => ({ ...p, peso: (tuttiNoti && totKwh > 0) ? p.kwh / totKwh : p.giorni / totGiorni }));
};

// Heatmap consumi: matrice { anni: [..], celle: { 'anno-mese': kWh }, max }.
// kWh mensili ottenuti ripartendo le bollette sui mesi (vedi sopra).
export const heatmapConsumi = () => {
  // I valori vengono dai CONSUMI MENSILI REALI letti dalle bollette (store
  // 'consumiMensili'). Prima si spalmava il totale bimestrale sui giorni: comodo ma
  // sbagliato fino al 19% su un mese. Se un mese non c'è, resta vuoto: non lo stimo.
  // La forma del risultato deve restare quella attesa dal componente: 'anni' stringhe
  // (usa .slice(2) per mostrare '25) e 'celle' NUMERI. La provenienza di ogni mese sta
  // a parte, in 'meta', per non cambiare il tipo delle celle.
  const celle = {}, meta = {};
  for (const c of state.consumiMensili) {
    const k = `${c.anno}-${c.mese}`;
    celle[k] = c.kwh;
    meta[k] = { fonte: c.fonte, conferme: c.conferme || 1 };
  }
  const anni = [...new Set(state.consumiMensili.map(c => String(c.anno)))].sort();
  const valori = Object.values(celle);
  return { anni, celle, meta, max: Math.max(1, ...valori) };
};

// tinte ben distinte anche per chi confonde i colori (le stesse dei panieri, nello stesso ordine)
export const VOCI_COSTO = [
  { k: 'materia', nome: 'Materia energia', colore: '#338ced' },
  { k: 'trasporto', nome: 'Trasporto', colore: '#e76624' },
  { k: 'oneri', nome: 'Oneri', colore: '#00a888' },
  { k: 'accise', nome: 'Accise', colore: '#d28e05' },
  { k: 'iva', nome: 'IVA', colore: '#9887ef' },
  { k: 'canone', nome: 'Canone TV', colore: '#d55181' },
  { k: 'altro', nome: 'Altro', colore: '#808A9E' },
];

// 'altro' della singola bolletta = totale − tutte le voci note (canone incluso).
// Include bonus (negativi), altri importi e residui di arrotondamento.
const _altroDi = (b) => {
  const note = (b.materia || 0) + (b.trasporto || 0) + (b.oneri || 0) + (b.accise || 0) + (b.iva || 0) + (b.canone || 0);
  return round2((b.totale || 0) - note);
};
const _voceDi = (b, k) => k === 'altro' ? _altroDi(b) : (b[k] || 0);

// Scomposizione delle voci di costo ANNO PER ANNO (barre impilate in €): quadra con le card.
export const scomposizioneCostiAnnuale = () => anniDisponibili().slice().reverse().map(anno => {
  const mesi = _mesiDi(anno);
  const r = { anno, tot: round2(mesi.reduce((t, m) => t + m.spesa, 0)) };
  for (const { k } of VOCI_COSTO) r[k] = round2(mesi.reduce((t, m) => t + m[k], 0));
  return r;
});

// Scomposizione voci di costo MESE PER MESE di un anno (per la pagina Riepilogo).
export const scomposizioneCostiMensile = (anno) => _mesiDi(anno).map(m => {
  const r = { mese: m.mese, label: mese3(m.mese) };
  for (const { k } of VOCI_COSTO) r[k] = round2(m[k]);
  r.tot = round2(VOCI_COSTO.reduce((t, { k }) => t + r[k], 0));
  return r;
}).filter(m => m.tot > 0);

// Consumo per fasce MESE PER MESE di un anno (per la pagina Riepilogo).
export const serieFasceMensile = (anno) => _mesiDi(anno).map(m => {
  const [f1, f2, f3] = partiIntere([m.f1, m.f2, m.f3], m.kwh);
  return { mese: m.mese, label: mese3(m.mese), f1, f2, f3, tot: Math.round(m.kwh) };   // lo stesso numero della mappa
}).filter(m => m.tot > 0);

// Confronto fornitori: €/kWh medio (tutto compreso), consumo, spesa, periodo.
// Ordinato dal più economico. Per decidere se il fornitore attuale conviene.
export const confrontoFornitori = () => {
  const per = {};
  for (const b of bolletteComplete()) {
    const f = b.fornitore || '?';
    per[f] = per[f] || { fornitore: f, spesa: 0, kwh: 0, n: 0, dal: b.al, al: b.al };
    per[f].spesa += b.totale; per[f].kwh += b.kwhTot; per[f].n++;
    if (b.dal < per[f].dal) per[f].dal = b.dal;
    if (b.al > per[f].al) per[f].al = b.al;
  }
  return Object.values(per)
    .filter(f => f.kwh > 0)
    .map(f => ({ ...f, spesa: round2(f.spesa), eurKwh: Math.round(f.spesa / f.kwh * 1000) / 1000 }))
    .sort((a, b) => a.eurKwh - b.eurKwh);
};

// ─────────────────────────────────────────────────────────────────────────────
// CONSUMI MENSILI REALI — salvataggio dello storico letto da una bolletta PDF.
// Conferma in silenzio i mesi già noti; segnala solo se un valore CONTRASTA con
// quello già in archivio, perché quello è l'unico caso che merita la tua attenzione.
// ─────────────────────────────────────────────────────────────────────────────
export const salvaConsumiMensili = async (mensili) => {
  const noti = new Map(state.consumiMensili.map(c => [c.id, c]));
  const daScrivere = [];
  let nuovi = 0, confermati = 0;
  const conflitti = [];
  for (const [id, m] of Object.entries(mensili || {})) {
    if (!/^\d{4}-\d{2}$/.test(id) || !(m.kwh > 0)) continue;
    const pre = noti.get(id);
    if (pre) {
      if (pre.kwh !== m.kwh) { conflitti.push({ id, vecchio: pre.kwh, nuovo: m.kwh }); continue; }
      confermati++;
      daScrivere.push({ ...pre, conferme: (pre.conferme || 1) + 1 });
      continue;
    }
    nuovi++;
    daScrivere.push({
      id, anno: +id.slice(0, 4), mese: +id.slice(5), kwh: m.kwh,
      f1: m.f1 ?? null, f2: m.f2 ?? null, f3: m.f3 ?? null,
      fonte: m.fonte, conferme: 1, manuale: true,
    });
  }
  if (daScrivere.length) { await dbBulkPut('consumiMensili', daScrivere); await refreshAll(); }
  return { nuovi, confermati, conflitti };
};

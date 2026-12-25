// confrontoService.js — Analisi › Confronta: come sono cambiate le spese e le entrate
// fra due periodi. Per ogni categoria: totale, quante volte, quanto ogni volta e una
// parola sul motivo del cambiamento. Una tantum fuori (come nei panieri).

import { state } from '../core/store.js';
import { round2, todayISO, toISO } from '../core/utils.js';
import { eUnaTantum, primaDataMovimenti } from './movimentiService.js';
import { vociTra } from './naturaService.js';
import { COLORI_PANIERE, COLORE_ALTRO, MAX_VOCI_COLORATE } from './panieriService.js';

export const MODI_CONFRONTO = ['anni', '12mesi', 'mese'];

const _sposta = (iso, mesi, giorni = 0) => {
  const [a, m, g] = iso.split('-').map(Number);
  // giorno oltre la fine del mese -> ultimo giorno (31 mar - 1 mese = 28/29 feb)
  const fine = new Date(a, m - 1 + mesi + 1, 0).getDate();
  return toISO(new Date(a, m - 1 + mesi, Math.min(g, fine) + giorni));
};

// Anni con almeno una spesa, fino all'anno in corso
export const anniConfrontabili = (oggi = todayISO()) => {
  const anni = new Set();
  for (const m of state.movimenti) if (m.tipo === 'spesa' && m.data <= oggi) anni.add(m.data.slice(0, 4));
  return [...anni].sort();
};

// I due periodi da confrontare. 'anni': annoA contro annoB; se uno dei due e' l'anno in
// corso, entrambi si fermano allo stesso giorno di oggi. '12mesi': gli ultimi 12 mesi
// contro i 12 prima. 'mese': il mese in corso fino a oggi contro lo stesso tratto
// dell'anno prima.
export const periodiConfronto = (modo, { annoA, annoB } = {}, oggi = todayISO()) => {
  if (modo === '12mesi') {
    const daB = _sposta(oggi, -12, 1);
    return { A: { da: _sposta(oggi, -24, 1), a: _sposta(oggi, -12) }, B: { da: daB, a: oggi } };
  }
  if (modo === 'mese') {
    const da = oggi.slice(0, 8) + '01';
    return { A: { da: _sposta(da, -12), a: _sposta(oggi, -12) }, B: { da, a: oggi } };
  }
  const Y = oggi.slice(0, 4);
  const corrente = annoA === Y || annoB === Y;
  const fino = corrente ? oggi.slice(5) : '12-31';
  const periodo = (anno) => ({ da: `${anno}-01-01`, a: `${anno}-${fino}` });
  return { A: periodo(annoA), B: periodo(annoB) };
};

// Il primo periodo comincia prima del primo movimento: il confronto non e' alla pari
export const periodoIncompleto = (p, primaData = primaDataMovimenti()) => p.da < primaData;

// Una parola sul perche' una categoria e' cambiata
export const motivoCambio = (r, tipo = 'spesa') => {
  const [caro, basso] = tipo === 'entrata' ? ['importi più alti', 'importi più bassi'] : ['più cari', 'meno cari'];
  if (!r.nA && r.nB) return 'nuova';
  if (r.nA && !r.nB) return 'sparita';
  const rn = r.nB / r.nA, rm = r.mediaB / r.mediaA;
  if (Math.abs(rn - 1) < 0.1 && Math.abs(rm - 1) < 0.1) return 'quasi uguale';
  if (rn >= 1.25 && rm <= 0.8) return `più spesso, ${basso}`;
  if (rn <= 0.8 && rm >= 1.25) return `meno spesso, ${caro}`;
  if (Math.abs(Math.log(rn)) >= Math.abs(Math.log(rm))) return rn > 1 ? 'più spesso' : 'meno spesso';
  return rm > 1 ? caro : basso;
};

const _movimenti = (p, tipo, unaTantum = false) => state.movimenti.filter(m =>
  m.tipo === tipo && m.data >= p.da && m.data <= p.a && eUnaTantum(m) === unaTantum);
const _somma = (movs) => round2(movs.reduce((t, m) => t + m.imp, 0));

// Entrate, spese e quello che resta nei due periodi; a parte le una tantum lasciate fuori
export const riepilogoConfronto = (A, B) => {
  const riga = (a, b) => ({ a, b, diff: round2(b - a) });
  const tot = (tipo, ut) => [_somma(_movimenti(A, tipo, ut)), _somma(_movimenti(B, tipo, ut))];
  const [ea, eb] = tot('entrata'), [sa, sb] = tot('spesa');
  return {
    entrate: riga(ea, eb), spese: riga(sa, sb), resta: riga(round2(ea - sa), round2(eb - sb)),
    unaTantum: { entrata: riga(...tot('entrata', true)), spesa: riga(...tot('spesa', true)) },
  };
};

// Due anni mese per mese, fino all'ultimo mese dei periodi: [{ mese: 0-11, a, b }]
export const mesiConfronto = (A, B, tipo = 'spesa') => {
  const n = Number(B.a.slice(5, 7));
  const out = Array.from({ length: n }, (_, mese) => ({ mese, a: 0, b: 0 }));
  for (const [k, p] of [['a', A], ['b', B]])
    for (const m of _movimenti(p, tipo)) out[Number(m.data.slice(5, 7)) - 1][k] += m.imp;
  return out.map(x => ({ ...x, a: round2(x.a), b: round2(x.b) }));
};

// Una categoria nei due periodi: i movimenti (dal piu' recente) e le sottocategorie
export const dettaglioConfronto = (A, B, tipo, macro, cat) => {
  const lista = (p) => _movimenti(p, tipo).filter(m => (m.macro || '') === macro && (m.cat || '') === cat)
    .sort((x, y) => y.data.localeCompare(x.data));
  const movA = lista(A), movB = lista(B);
  const sub = new Map();
  for (const [k, movs] of [['a', movA], ['b', movB]]) for (const m of movs) {
    const r = sub.get(m.sub || '') || { nome: m.sub || '', a: 0, b: 0 };
    r[k] += m.imp; sub.set(m.sub || '', r);
  }
  return { movA, movB, sub: [...sub.values()].map(r => ({ nome: r.nome, a: round2(r.a), b: round2(r.b), diff: round2(r.b - r.a) }))
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff)) };
};

export const confrontoAbitudini = (A, B, tipo = 'spesa') => {
  // le entrate stanno quasi tutte in un gruppo solo: li' il peso si guarda per categoria
  const gruppoDi = (m) => (tipo === 'entrata' ? m.cat || m.macro : m.macro) || 'Altro';
  const righe = new Map();
  const totMacro = { A: {}, B: {} };
  let totA = 0, totB = 0;
  const aggiungi = (lato, m) => {
    const k = `${m.macro || ''}›${m.cat || ''}`;
    const r = righe.get(k) || { macro: m.macro || '', cat: m.cat || '', totA: 0, nA: 0, totB: 0, nB: 0 };
    r['tot' + lato] += m.imp; r['n' + lato] += 1;
    righe.set(k, r);
    totMacro[lato][gruppoDi(m)] = (totMacro[lato][gruppoDi(m)] || 0) + m.imp;
  };
  for (const m of _movimenti(A, tipo)) { aggiungi('A', m); totA += m.imp; }
  for (const m of _movimenti(B, tipo)) { aggiungi('B', m); totB += m.imp; }

  const categorie = [...righe.values()].map(r => {
    const x = { ...r, totA: round2(r.totA), totB: round2(r.totB),
      mediaA: r.nA ? round2(r.totA / r.nA) : 0, mediaB: r.nB ? round2(r.totB / r.nB) : 0 };
    x.diff = round2(x.totB - x.totA);
    x.motivo = motivoCambio(x, tipo);
    return x;
  }).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  // chi e' salito e chi e' sceso, ognuno col suo totale
  const parte = (segno) => {
    const voci = categorie.filter(c => c.diff * segno > 0);
    return { voci, tot: round2(voci.reduce((t, c) => t + c.diff, 0)) };
  };

  // composizione: le 4 macro piu' pesanti nel secondo periodo, colori fissi, il resto in Altro
  const principali = Object.entries(totMacro.B).sort((a, b) => b[1] - a[1]).slice(0, MAX_VOCI_COLORATE).map(([k]) => k);
  const quote = (lato, tot) => {
    const seg = principali.map((k, i) => ({ k, nome: k, colore: COLORI_PANIERE[i], v: totMacro[lato][k] || 0 }));
    const altro = Object.entries(totMacro[lato]).filter(([k]) => !principali.includes(k)).reduce((t, [, v]) => t + v, 0);
    if (altro > 0) seg.push({ k: 'altro', nome: 'Tutto il resto', colore: COLORE_ALTRO, v: altro });
    return seg.map(s => ({ ...s, v: round2(s.v), pct: tot > 0 ? Math.round(s.v / tot * 100) : 0 }));
  };

  // bisogni e desideri (quota sulle spese classificate)
  const natura = (p) => {
    const v = vociTra(p.da, p.a, { escludiUnaTantum: true });
    const cl = v.B + v.D;
    return { bisogni: cl > 0 ? Math.round(v.B / cl * 100) : null, desideri: cl > 0 ? Math.round(v.D / cl * 100) : null };
  };

  return {
    totA: round2(totA), totB: round2(totB),
    pct: totA > 0 ? Math.round((totB - totA) / totA * 100) : null,
    categorie, salite: parte(1), scese: parte(-1),
    composizione: { A: quote('A', totA), B: quote('B', totB) },
    natura: tipo === 'spesa' ? { A: natura(A), B: natura(B) } : null,
  };
};

// confrontoService.js — Analisi › Confronta: come sono cambiate le spese e le entrate
// fra due periodi, o fra piu' anni (fino a MAX_ANNI). Ogni calcolo riceve l'elenco dei
// periodi, dal piu' vecchio al piu' recente, e risponde con un valore per periodo. Per ogni categoria: totale, quante volte, quanto ogni volta e una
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

export const MIN_ANNI = 2, MAX_ANNI = 4;

// Gli anni con cui si apre la pagina: gli ultimi due. A gennaio l'anno nuovo ha pochi
// giorni e non dice nulla: si parte dai due completi (resta fra i pulsanti).
export const anniPredefiniti = (anni, oggi = todayISO()) => {
  const maturi = oggi.slice(5, 7) === '01' ? anni.filter(a => a < oggi.slice(0, 4)) : anni;
  return (maturi.length >= MIN_ANNI ? maturi : anni).slice(-MIN_ANNI);
};

// Accende o spegne un anno fra quelli scelti: null se si uscirebbe dai limiti
export const cambiaAnno = (scelti, anno) => {
  const nuovi = scelti.includes(anno) ? scelti.filter(a => a !== anno) : [...scelti, anno].sort();
  return nuovi.length < MIN_ANNI || nuovi.length > MAX_ANNI ? null : nuovi;
};

// I periodi da confrontare. 'anni': gli anni scelti; se c'e' l'anno in corso si fermano
// tutti allo stesso giorno di oggi. '12mesi': gli ultimi 12 mesi contro i 12 prima.
// 'mese': il mese in corso fino a oggi contro lo stesso tratto dell'anno prima.
export const periodiConfronto = (modo, anni = [], oggi = todayISO()) => {
  if (modo === '12mesi') {
    return [{ da: _sposta(oggi, -24, 1), a: _sposta(oggi, -12) }, { da: _sposta(oggi, -12, 1), a: oggi }];
  }
  if (modo === 'mese') {
    const da = oggi.slice(0, 8) + '01';
    return [{ da: _sposta(da, -12), a: _sposta(oggi, -12) }, { da, a: oggi }];
  }
  const fino = anni.includes(oggi.slice(0, 4)) ? oggi.slice(5) : '12-31';
  return anni.map(anno => ({ da: `${anno}-01-01`, a: `${anno}-${fino}` }));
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

// Entrate, spese e quello che resta in ogni periodo; a parte le una tantum lasciate fuori
export const riepilogoConfronto = (periodi) => {
  const tot = (tipo, ut) => periodi.map(p => _somma(_movimenti(p, tipo, ut)));
  const entrate = tot('entrata'), spese = tot('spesa');
  return {
    entrate, spese, resta: entrate.map((e, i) => round2(e - spese[i])),
    unaTantum: { entrata: tot('entrata', true), spesa: tot('spesa', true) },
  };
};

// Anni mese per mese, fino all'ultimo mese dei periodi: [{ mese: 0-11, tot: [uno per anno] }]
export const mesiConfronto = (periodi, tipo = 'spesa') => {
  const n = Number(periodi[0].a.slice(5, 7));
  const out = Array.from({ length: n }, (_, mese) => ({ mese, tot: periodi.map(() => 0) }));
  periodi.forEach((p, i) => { for (const m of _movimenti(p, tipo)) out[Number(m.data.slice(5, 7)) - 1].tot[i] += m.imp; });
  return out.map(x => ({ ...x, tot: x.tot.map(round2) }));
};

const _diff = (tot) => round2(tot[tot.length - 1] - tot[0]);

// Una categoria in ogni periodo: i movimenti (dal piu' recente) e le sottocategorie
export const dettaglioConfronto = (periodi, tipo, macro, cat) => {
  const mov = periodi.map(p => _movimenti(p, tipo).filter(m => (m.macro || '') === macro && (m.cat || '') === cat)
    .sort((x, y) => y.data.localeCompare(x.data)));
  const sub = new Map();
  mov.forEach((movs, i) => { for (const m of movs) {
    const r = sub.get(m.sub || '') || { nome: m.sub || '', tot: periodi.map(() => 0) };
    r.tot[i] += m.imp; sub.set(m.sub || '', r);
  } });
  return { mov, sub: [...sub.values()].map(r => ({ nome: r.nome, tot: r.tot.map(round2), diff: _diff(r.tot) }))
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff)) };
};

// "Su e giu'": alla fine e' quasi come all'inizio, ma in mezzo e' cambiata parecchio.
// Con due soli periodi non succede mai: la differenza e' tutta l'oscillazione.
const _oscilla = (tot) => {
  const max = Math.max(...tot), escursione = max - Math.min(...tot);
  return escursione >= max / 4 && Math.abs(_diff(tot)) <= escursione / 4;
};

export const confrontoAbitudini = (periodi, tipo = 'spesa') => {
  // le entrate stanno quasi tutte in un gruppo solo: li' il peso si guarda per categoria
  const gruppoDi = (m) => (tipo === 'entrata' ? m.cat || m.macro : m.macro) || 'Altro';
  const vuoto = () => periodi.map(() => 0);
  const righe = new Map(), gruppi = {}, tot = vuoto(), ultimo = periodi.length - 1;
  periodi.forEach((p, i) => { for (const m of _movimenti(p, tipo)) {
    const k = `${m.macro || ''}›${m.cat || ''}`;
    const r = righe.get(k) || { macro: m.macro || '', cat: m.cat || '', tot: vuoto(), n: vuoto() };
    r.tot[i] += m.imp; r.n[i] += 1; righe.set(k, r);
    (gruppi[gruppoDi(m)] ||= vuoto())[i] += m.imp;
    tot[i] += m.imp;
  } });

  const categorie = [...righe.values()].map(r => {
    const x = { ...r, tot: r.tot.map(round2), media: r.tot.map((t, i) => (r.n[i] ? round2(t / r.n[i]) : 0)) };
    x.diff = _diff(x.tot);
    x.oscilla = _oscilla(x.tot);
    x.motivo = motivoCambio({ nA: x.n[0], nB: x.n[ultimo], mediaA: x.media[0], mediaB: x.media[ultimo] }, tipo);
    return x;
  }).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  // chi e' salito, chi e' sceso (dal primo all'ultimo periodo) e chi e' andato su e giu'
  const parte = (voci) => ({ voci, tot: round2(voci.reduce((t, c) => t + c.diff, 0)) });
  const escursione = (c) => Math.max(...c.tot) - Math.min(...c.tot);

  // composizione: i 4 gruppi piu' pesanti nell'ultimo periodo, colori fissi, il resto insieme
  const principali = Object.entries(gruppi).filter(([, v]) => v[ultimo] > 0).sort((a, b) => b[1][ultimo] - a[1][ultimo]).slice(0, MAX_VOCI_COLORATE).map(([k]) => k);
  const composizione = principali.map((k, i) => ({ nome: k, colore: COLORI_PANIERE[i], tot: gruppi[k] }));
  const altri = Object.keys(gruppi).filter(k => !principali.includes(k));
  if (altri.length) composizione.push({ nome: 'Tutto il resto', colore: COLORE_ALTRO, tot: vuoto().map((_, i) => altri.reduce((t, k) => t + gruppi[k][i], 0)) });

  // bisogni e desideri (quota sulle spese classificate), null se in un periodo non ce ne sono
  const natura = periodi.map(p => {
    const v = vociTra(p.da, p.a, { escludiUnaTantum: true }), cl = v.B + v.D;
    return cl > 0 ? { bisogni: Math.round(v.B / cl * 100), desideri: Math.round(v.D / cl * 100) } : null;
  });

  return {
    tot: tot.map(round2), categorie,
    salite: parte(categorie.filter(c => !c.oscilla && c.diff > 0)),
    scese: parte(categorie.filter(c => !c.oscilla && c.diff < 0)),
    oscillanti: parte(categorie.filter(c => c.oscilla).sort((a, b) => escursione(b) - escursione(a))),
    composizione: composizione.map(s => ({ ...s, tot: s.tot.map(round2), pct: s.tot.map((v, i) => (tot[i] > 0 ? Math.round(v / tot[i] * 100) : 0)) })),
    natura: tipo === 'spesa' && natura.every(Boolean) ? natura : null,
  };
};

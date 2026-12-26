// filtriService.js — I filtri di Cerca (4.4): cosa significano e come si leggono. Logica pura.

import { state } from '../core/store.js';
import { fmtGiornoMese, fmtNum, toISO } from '../core/utils.js';
import { SENZA } from './movimentiService.js';

export const FILTRI_VUOTI = { tipo: '', macro: '', cat: '', sub: '', conto: '', tag: '', da: '', a: '', min: '', max: '' };
export const SENZA_SUB_FILTRO = '__vuota__';
export const TIPI = [['spesa', 'Spese'], ['entrata', 'Entrate'], ['trasferimento', 'Accantonati']];

// "1.200,50", "1200.5", "1200" -> numero; vuoto o illeggibile -> null
export const importoDa = (testo) => {
  const t = String(testo ?? '').replace(/[\s€]/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};

// Quello che serve a cercaMovimenti: importi come numeri, estremi invertiti rimessi in ordine
export const filtriPerRicerca = (f) => {
  let { da, a } = f, min = importoDa(f.min), max = importoDa(f.max);
  if (da && a && da > a) [da, a] = [a, da];
  if (min != null && max != null && min > max) [min, max] = [max, min];
  return { ...f, da, a, min, max };
};

// Periodi pronti: { id, nome, da, a }
export const periodiRapidi = (oggi = toISO(new Date())) => {
  const [y, m] = oggi.split('-').map(Number), d = (...x) => toISO(new Date(...x));
  return [
    { id: 'mese', nome: 'Questo mese', da: d(y, m - 1, 1), a: d(y, m, 0) },
    { id: 'scorso', nome: 'Mese scorso', da: d(y, m - 2, 1), a: d(y, m - 1, 0) },
    { id: 'tre', nome: 'Ultimi 3 mesi', da: d(y, m - 3, 1), a: oggi },
    { id: 'dodici', nome: 'Ultimi 12 mesi', da: d(y, m - 12, 1), a: oggi },
  ];
};
export const annoIntero = (anno) => ({ da: `${anno}-01-01`, a: `${anno}-12-31` });
export const anniMovimenti = () => [...new Set(state.movimenti.map(m => m.data.slice(0, 4)))].sort().reverse();
// conti che compaiono davvero nei movimenti, anche quelli chiusi: dal piu' usato
export const contiMovimenti = () => {
  const n = {};
  for (const m of state.movimenti) for (const c of new Set([m.conto, m.contoDest])) if (c) n[c] = (n[c] || 0) + 1;
  return Object.keys(n).sort((x, y) => n[y] - n[x]);
};

const _periodo = ({ da, a }, oggi) => {
  const p = periodiRapidi(oggi).find(x => x.da === da && x.a === a);
  if (p) return p.nome;
  if (da && a && da.slice(0, 4) === a.slice(0, 4) && da.endsWith('-01-01') && a.endsWith('-12-31')) return da.slice(0, 4);
  const g = (iso) => `${fmtGiornoMese(iso)} ${iso.slice(2, 4)}`;
  return da && a ? `${g(da)} – ${g(a)}` : da ? `dal ${g(da)}` : a ? `fino al ${g(a)}` : '';
};
const _importo = ({ min, max }) => {
  const e = (n) => fmtNum(n, Number.isInteger(n) ? 0 : 2);
  return min != null && max != null ? `${e(min)} – ${e(max)} €` : min != null ? `da ${e(min)} €` : max != null ? `fino a ${e(max)} €` : '';
};

// I filtri come si vedono sotto al campo: { id, nome, valore } con valore '' se spento
export const vociFiltro = (grezzi, oggi) => {
  const f = filtriPerRicerca(grezzi);
  return [
    { id: 'periodo', nome: 'Periodo', valore: _periodo(f, oggi), campi: ['da', 'a'] },
    { id: 'categoria', nome: 'Categoria', valore: f.sub === SENZA_SUB_FILTRO ? `${f.cat || f.macro} › ${SENZA.sub}` : f.sub ? `${f.cat} › ${f.sub}` : f.cat || f.macro, campi: ['macro', 'cat', 'sub'] },
    { id: 'tipo', nome: 'Tipo', valore: TIPI.find(t => t[0] === f.tipo)?.[1] || '', campi: ['tipo'] },
    { id: 'conto', nome: 'Conto', valore: f.conto, campi: ['conto'] },
    { id: 'importo', nome: 'Importo', valore: _importo(f), campi: ['min', 'max'] },
    { id: 'tag', nome: 'Tag', valore: f.tag, campi: ['tag'] },
  ];
};

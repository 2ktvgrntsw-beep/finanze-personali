// iconeService.js — Quale icona ha una categoria (3.97). Unica regola, per tutte le pagine:
//  1. quella scelta a mano (campo `icona` della riga di anagrafica: segue rinomine e backup);
//  2. quella proposta dal nome (iconeCategorie.js);
//  3. una sottocategoria sconosciuta prende quella della sua categoria, una categoria
//     sconosciuta il disegno generico. Un gruppo ha il suo disegno in icons.js.
// La tinta ("un colore per gruppo") e' sempre quella del gruppo.

import { dbAdd } from '../core/db.js';
import { state, refreshAll } from '../core/store.js';
import { uid } from '../core/utils.js';
import { iconaMacro, conTinta } from '../core/icons.js';
import { proponiIcona, disegnoIcona, esisteIcona } from '../core/iconeCategorie.js';

const _k = (macro, cat, sub) => [macro, cat || '', sub || ''].join('›');

// scelte a mano, ricavate una volta per ogni caricamento dell'anagrafica
let _di = null, _scelte = new Map();
const _mappa = () => {
  if (_di !== state.categorie) {
    _di = state.categorie;
    _scelte = new Map(_di.filter(c => c.icona && esisteIcona(c.icona)).map(c => [_k(c.macro, c.cat, c.sub), c.icona]));
  }
  return _scelte;
};

export const iconaScelta = (macro, cat = '', sub = '') => _mappa().get(_k(macro, cat, sub)) || null;

// La chiave del catalogo per un nodo; null = il disegno del gruppo
export const chiaveIcona = (macro, cat = '', sub = '') =>
  iconaScelta(macro, cat, sub)
  || (sub ? proponiIcona(sub) || chiaveIcona(macro, cat) : cat ? proponiIcona(cat) || 'altro' : null);

export const iconaCategoria = (macro, cat = '', sub = '') => {
  const k = chiaveIcona(macro, cat, sub);
  return k ? conTinta(disegnoIcona(k), macro) : iconaMacro(macro);
};

// Sceglie (o toglie, con null) l'icona di un nodo. La riga di anagrafica del nodo puo' non
// esserci (una categoria esiste gia' solo grazie alle sue sottocategorie): allora si aggiunge.
export const impostaIcona = async (macro, cat, sub, icona) => {
  const c = state.categorie.find(x => x.macro === macro && (x.cat || '') === (cat || '') && (x.sub || '') === (sub || ''));
  if (!c && !icona) return;
  await dbAdd('categorie', { ...(c || { id: uid(), macro, cat: cat || '', sub: sub || '', attiva: true }), icona: icona || '' });
  await refreshAll();
};

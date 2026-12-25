// panieriService.js — Panieri di voci per l'analisi pluriennale.
// Un paniere è un insieme di voci {macro, cat?, sub?} (es. "Auto" = macro Trasporti
// > Carburante + Assicurazione + Bollo). Le somme considerano le SPESE.
// REGOLA ANTI-DOPPIO CONTEGGIO: ogni movimento è attribuito alla PRIMA voce del
// paniere che lo matcha, nell'ordine di selezione. Così un paniere con
// "Trasporti" (macro intera) + "Trasporti > Carburante" non conta due volte.

import { state } from '../core/store.js';
import { round2, todayISO } from '../core/utils.js';
import { confrontoAnnoPrima, annoIncompleto, primaDataMovimenti, eUnaTantum, eDopoOggi } from './movimentiService.js';

// 3.73: quattro tinte in ordine fisso (validate sul fondo scuro), poi "Altro" grigio e
// "Una tantum" viola. Mai una tinta generata per la quinta voce: finisce in Altro.
export const COLORI_PANIERE = ['#338ced', '#e76624', '#00a888', '#d28e05'];
export const COLORE_ALTRO = '#808A9E';
export const COLORE_UNA_TANTUM = '#9887ef';
export const MAX_VOCI_COLORATE = 4;

export const etichettaVoce = (v) =>
  [v.macro, v.cat, v.sub].filter(Boolean).join(' › ');

// il movimento appartiene alla voce? (macro obbligatoria, cat/sub se presenti)
const _matchVoce = (m, v) => {
  if (m.macro !== v.macro) return false;
  if (v.cat && m.cat !== v.cat) return false;
  if (v.sub && m.sub !== v.sub) return false;
  return true;
};

// indice della prima voce che matcha (-1 = fuori paniere)
const _voceDi = (m, voci) => {
  for (let i = 0; i < voci.length; i++) if (_matchVoce(m, voci[i])) return i;
  return -1;
};

// Somma del paniere per un anno: { tot, perVoce: [x0, x1, ...], nMov }
export const sommaPaniere = (voci, anno, oggi = todayISO()) => {
  const perVoce = voci.map(() => 0);
  let nMov = 0;
  for (const m of state.movimenti) {
    if (m.tipo !== 'spesa' || eDopoOggi(m, oggi)) continue;
    if (!m.data.startsWith(String(anno))) continue;
    const i = _voceDi(m, voci);
    if (i === -1) continue;
    perVoce[i] += m.imp; nMov++;
  }
  return { tot: round2(perVoce.reduce((a, b) => a + b, 0)), perVoce: perVoce.map(round2), nMov };
};

// nome breve di una voce: l'ultimo livello ("Utenze"), il percorso intero solo se due
// voci del paniere finirebbero con lo stesso nome
export const nomeBreve = (v, voci) => {
  const corto = v.sub || v.cat || v.macro;
  // "Casa" da solo, per Assicurazioni › Casa, si confonderebbe con la macro Casa
  const ambiguo = corto !== v.macro && voci.some(x => x.macro === corto);
  const doppio = voci.filter(x => (x.sub || x.cat || x.macro) === corto).length > 1;
  return doppio || ambiguo ? etichettaVoce(v) : corto;
};

// ── ANALISI DI UN PANIERE (3.73) ────────────────────────────────────────────
// Anni fino a oggi (niente anni futuri), ognuno con: totale, parte una tantum, confronto
// con l'anno prima a parita' di calendario e senza una tantum (confrontoAnnoPrima), e il primo
// anno segnato come incompleto se i dati partono dopo gennaio.
// Grafico: le QUATTRO voci piu' pesanti hanno un colore, le altre vanno in "Altro"; le
// spese una tantum stanno in un segmento loro, cosi' non sembrano un rincaro.
export const analisiPaniere = (voci, oggi = todayISO()) => {
  const dentro = (m) => m.tipo === 'spesa' && _voceDi(m, voci) !== -1;
  const perAnno = {};
  const pesi = voci.map(() => 0);
  for (const m of state.movimenti) {
    if (!dentro(m) || eDopoOggi(m, oggi)) continue;
    const a = m.data.slice(0, 4), i = _voceDi(m, voci);
    if (!perAnno[a]) perAnno[a] = { voci: voci.map(() => 0), unaTantum: 0 };
    if (eUnaTantum(m)) perAnno[a].unaTantum += m.imp;
    else { perAnno[a].voci[i] += m.imp; pesi[i] += m.imp; }
  }
  const ordine = pesi.map((p, i) => [p, i]).sort((x, y) => y[0] - x[0]).map(([, i]) => i);
  const colorate = ordine.slice(0, MAX_VOCI_COLORATE).filter(i => pesi[i] > 0);
  const conAltro = voci.length > colorate.length && ordine.slice(MAX_VOCI_COLORATE).some(i => pesi[i] > 0);
  const haUnaTantum = Object.values(perAnno).some(x => x.unaTantum > 0);
  const segmenti = [
    ...colorate.map((i, j) => ({ k: 'v' + i, nome: nomeBreve(voci[i], voci), colore: COLORI_PANIERE[j] })),
    ...(conAltro ? [{ k: 'altro', nome: 'Altro', colore: COLORE_ALTRO }] : []),
    ...(haUnaTantum ? [{ k: 'ut', nome: 'Una tantum', colore: COLORE_UNA_TANTUM }] : []),
  ];
  const pd = primaDataMovimenti();
  const anni = Object.keys(perAnno).sort().map(anno => {
    const x = perAnno[anno];
    const valori = { altro: 0, ut: round2(x.unaTantum) };
    x.voci.forEach((v, i) => { if (colorate.includes(i)) valori['v' + i] = round2(v); else valori.altro += v; });
    valori.altro = round2(valori.altro);
    const tot = round2(x.voci.reduce((s, v) => s + v, 0) + x.unaTantum);
    // il confronto lascia fuori le una tantum da ENTRAMBI gli anni (come il "solito"):
    // l'anno dell'auto saldata non e' un rincaro delle spese fisse
    return { anno, tot, unaTantum: round2(x.unaTantum), valori, incompleto: annoIncompleto(anno, pd),
      confronto: confrontoAnnoPrima(m => dentro(m) && !eUnaTantum(m), anno, oggi) };
  });
  return { anni, segmenti };
};

// Le voci di un anno, dalla piu' pesante, con la quota sul totale del paniere.
export const vociPaniereAnno = (voci, anno) => {
  const { tot, perVoce } = sommaPaniere(voci, anno);
  return voci.map((v, i) => ({ nome: nomeBreve(v, voci), percorso: etichettaVoce(v), val: perVoce[i],
    pct: tot > 0 ? Math.round(perVoce[i] / tot * 100) : 0 }))
    .filter(x => x.val > 0).sort((a, b) => b.val - a.val);
};

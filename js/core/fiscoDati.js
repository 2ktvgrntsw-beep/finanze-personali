// fiscoDati.js — I DATI FISCALI DELL'UTENTE nello store 'fisco' (dalla 3.65).
//
// Tre generi di record in uno store solo, chiave 'id':
//   '730'        una dichiarazione per anno d'imposta          id '730-<anno>'
//   'cu'         una riga certificata per (anno, datore)       id 'cu-<anno>-<datore>'
//   'intervento' un intervento edilizio in detrazione          id 'int-<tipo>-<annoSpesa>'
// 'ordine' conserva l'ordine originale delle righe (i datori dello stesso anno, gli
// interventi). In memoria (state.fisco) i record tornano tre liste semplici, senza i
// campi tecnici: i calcoli di dichiarazioni.js e fiscoUfficiale.js non cambiano.
//
// Sono dati dell'UTENTE: entrano nel backup JSON e nell'Excel (foglio "Fisco").

const CAMPI_TECNICI = new Set(['id', 'genere', 'ordine']);

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const idFisco = (genere, r) =>
  genere === '730' ? `730-${r.anno}`
  : genere === 'cu' ? `cu-${r.anno}-${slug(r.datore)}`
  : `int-${slug(r.tipo)}-${r.annoSpesa}`;

// Liste → record dello store.
export const recordFisco = ({ dichiarazioni = [], certificati = [], interventi = [] }) => [
  ...dichiarazioni.map((r, i) => ({ ...r, id: idFisco('730', r), genere: '730', ordine: i })),
  ...certificati.map((r, i) => ({ ...r, id: idFisco('cu', r), genere: 'cu', ordine: i })),
  ...interventi.map((r, i) => ({ ...r, id: idFisco('intervento', r), genere: 'intervento', ordine: i })),
];

const pulito = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => !CAMPI_TECNICI.has(k)));
// 730 e CU per anno (a parita', nell'ordine originale: i datori in ordine cronologico);
// gli interventi nell'ordine originale (prima i recuperi, poi il bonus arredo).
const ORD = (r) => r.ordine ?? Infinity;
const perAnno = (a, b) => a.anno - b.anno || ORD(a) - ORD(b);
const perOrdine = (a, b) => ORD(a) - ORD(b) || a.annoSpesa - b.annoSpesa;

// Record dello store → le tre liste di state.fisco.
export const dividiFisco = (records = []) => {
  const di = (g, ord) => records.filter(r => r.genere === g).sort(ord).map(pulito);
  return { dichiarazioni: di('730', perAnno), certificati: di('cu', perAnno), interventi: di('intervento', perOrdine) };
};

// EXCEL: un foglio solo, una riga per record. Gli oggetti annidati (le detrazioni del
// 730) diventano colonne col punto ('detr.recupero') e tornano oggetti all'import.
export const righeFisco = (records = []) => records.map(r => {
  const riga = {};
  for (const [k, v] of Object.entries(r)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v)) riga[`${k}.${k2}`] = v2;
    } else riga[k] = v;
  }
  return riga;
});

export const fiscoDaRighe = (righe = []) => righe
  .filter(r => r && r.id && r.genere)
  .map(riga => {
    const r = {};
    for (const [k, v] of Object.entries(riga)) {
      if (v === '' || v == null) continue;
      const i = k.indexOf('.');
      if (i > 0) (r[k.slice(0, i)] ||= {})[k.slice(i + 1)] = v;
      else r[k] = v;
    }
    r.id = String(r.id);
    r.genere = String(r.genere);
    return r;
  });

// fiscoUfficiale.js — DATO FISCALE CERTIFICATO DAL DATORE (CU o conguaglio di dicembre),
// anno per anno e datore per datore. Fonte di SECONDO livello: sopra c'e' il 730.
// Limiti: le detrazioni qui sono solo quelle da lavoro dipendente, e con due datori
// nello stesso anno la somma delle IRPEF lorde non e' l'IRPEF lorda dell'anno (la
// progressivita' si ricompone solo nella dichiarazione). Le righe con 'daVerificare'
// non si usano per i confronti.
//
// Dalla 3.65 i dati vivono nello store 'fisco' (vedi fiscoDati.js) e nel backup.

import { state } from './store.js';

// Le righe certificate presenti, in ordine di anno.
export const certificati = () => state.fisco.certificati;


// Gli scaglioni stanno in dichiarazioni.js insieme al 730: una tabella sola, per anno.
// Qui si ri-esportano per non rompere chi importava da questo modulo.
export { scaglioniDi, irpefPerScaglioni, irpefPerScaglioni as irpefTeorica } from './dichiarazioni.js';

// Totale certificato di un ANNO (sommando i datori che hanno lavorato in quell'anno).
export const certificatoDi = (anno) => {
  const righe = certificati().filter(x => x.anno === Number(anno));
  if (!righe.length) return null;
  const s = (c) => Math.round(righe.reduce((t, x) => t + (x[c] || 0), 0) * 100) / 100;
  return {
    anno: Number(anno), datori: righe.map(x => x.datore), fonti: [...new Set(righe.map(x => x.fonte))],
    imponibile: s('imponibile'), irpefTrattenuta: s('irpefTrattenuta'),
    detrazioni: s('detrazioni'), addReg: s('addReg'), addCom: s('addCom'),
    completo: righe.every(x => x.fonte === 'busta'),
    piuDatori: righe.length > 1,
    daVerificare: righe.filter(x => x.daVerificare).map(x => `${x.datore}: ${x.daVerificare}`),
  };
};

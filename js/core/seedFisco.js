// seedFisco.js — Prima copia dei dati fiscali (730, CU, interventi) nello store 'fisco'.
//
// Sono dati dell'UTENTE, non dell'app: niente impronta che riscrive. Si aggiungono solo
// i record che MANCANO (per id), senza mai toccare quelli presenti. Cosi':
//  · al primo avvio della 3.65 lo store si riempie dal codice;
//  · un ripristino da un backup vecchio (senza lo store 'fisco') non lascia il Fisco
//    vuoto: al riavvio i record mancanti tornano;
//  · nessun flag in meta: il backup non lo porterebbe con se'.
// Col passo 2 del piano privacy il seed sparisce e lo store vive solo di backup.

import { DICHIARAZIONI_SEED, CERTIFICATI_SEED, INTERVENTI_SEED } from './fiscoSeedData.js';
import { recordFisco } from './fiscoDati.js';
import { dbAll, dbBulkPut } from './db.js';

export const recordFiscoSeed = () => recordFisco({
  dichiarazioni: DICHIARAZIONI_SEED, certificati: CERTIFICATI_SEED, interventi: INTERVENTI_SEED,
});

// Decisione pura: quali record del seed mancano nello store.
export const pianoSeedFisco = (presenti, seed) => {
  const ids = new Set(presenti.map(r => r.id));
  return seed.filter(r => !ids.has(r.id));
};

export const seedFiscoSeNecessario = async () => {
  const mancanti = pianoSeedFisco(await dbAll('fisco'), recordFiscoSeed());
  if (!mancanti.length) return false;
  await dbBulkPut('fisco', mancanti);
  return true;
};

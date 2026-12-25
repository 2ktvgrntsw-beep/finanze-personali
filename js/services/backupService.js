// backupService.js — Backup automatico interno + rilevamento perdita dati.
// A ogni avvio salva una copia compatta di tutti i dati in uno store separato ('meta',
// chiave dedicata). Se all'avvio i dati principali risultano vuoti MA esiste una copia,
// propone il ripristino. Copre bug/corruzioni/azzeramenti; NON copre lo "sfratto" di iOS
// (che cancella tutto il contenitore) — per quello serve il backup completo.

import { dbAll, dbAdd, dbGet, dbSostituisci } from '../core/db.js';
import { refreshAll } from '../core/store.js';
import { dopoRipristino } from './strumentiService.js';

const CHIAVE_BACKUP = '_backup_auto';
const CHIAVE_ULTIMO_EXCEL = '_ultimo_backup_excel';
// TUTTI gli store con dati dell'utente ('meta' esclusa: contiene flag interni e il
// backup automatico stesso). Se manca uno store qui, i suoi dati NON sopravvivono
// al ripristino: è già successo con l'obiettivo liquidità, non deve ripetersi.
export const STORE_DATI = ['movimenti', 'conti', 'categorie', 'tag', 'ricorrenti', 'regole', 'snapshot', 'mutuo', 'finanziamenti', 'eventiMutuo', 'suggerimenti', 'bollette', 'obiettivi', 'panieri', 'stipendi', 'consumiMensili', 'strumenti', 'natura', 'fisco'];

// Salva una copia interna di tutti i dati (chiamata a ogni avvio, dopo il refresh).
export const salvaBackupAuto = async () => {
  const dati = {};
  for (const s of STORE_DATI) dati[s] = await dbAll(s);
  const totMov = (dati.movimenti || []).length;
  // non sovrascrivere un backup buono con uno vuoto (se per qualche motivo i dati sono spariti)
  if (totMov === 0) {
    const esistente = await dbGet('meta', CHIAVE_BACKUP);
    if (esistente && esistente.valore && esistente.valore.contatori && esistente.valore.contatori.movimenti > 0) {
      return; // preserva il backup precedente (che ha dati)
    }
  }
  await dbAdd('meta', {
    chiave: CHIAVE_BACKUP,
    valore: {
      data: new Date().toISOString(),
      contatori: Object.fromEntries(Object.entries(dati).map(([k, v]) => [k, v.length])),
      dati,
    },
  });
};

// Verifica se serve proporre un ripristino: dati principali vuoti ma backup con dati.
export const rilevaPerdita = async () => {
  const movimenti = await dbAll('movimenti');
  if (movimenti.length > 0) return null;   // dati presenti, nessuna perdita
  const backup = await dbGet('meta', CHIAVE_BACKUP);
  if (backup && backup.valore && backup.valore.contatori && backup.valore.contatori.movimenti > 0) {
    return { data: backup.valore.data, contatori: backup.valore.contatori };
  }
  return null;
};

// Ripristina dal backup interno.
export const ripristinaBackupAuto = async () => {
  const backup = await dbGet('meta', CHIAVE_BACKUP);
  if (!backup || !backup.valore || !backup.valore.dati) return false;
  const dati = backup.valore.dati;
  await dbSostituisci(Object.fromEntries(STORE_DATI.map(s => [s, dati[s] || []])));
  await refreshAll();
  return true;
};

// --- Promemoria backup ---
// Lo spegne SOLO il backup completo (.json), quello da cui si ripristina senza perdere nulla (4.0).
export const registraBackupFatto = async () => {
  await dbAdd('meta', { chiave: CHIAVE_ULTIMO_EXCEL, valore: new Date().toISOString() });
};

// Dopo quanti giorni senza un backup esportato l'app lo ricorda (Spese e
// Impostazioni): una regola sola, 3.61. Funzione pura, testata.
export const GIORNI_PROMEMORIA_BACKUP = 14;
export const backupDaFare = (giorni) => giorni === null || giorni > GIORNI_PROMEMORIA_BACKUP;

// Giorni dall'ultimo backup completo (null se mai fatto).
export const giorniDaUltimoBackup = async () => {
  const rec = await dbGet('meta', CHIAVE_ULTIMO_EXCEL);
  if (!rec || !rec.valore) return null;
  const diff = Date.now() - new Date(rec.valore).getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
};

// --- Backup JSON (formato di recovery PRIMARIO) ---
// Nessuna libreria esterna, nessun limite di cella, nessuna perdita di tipo:
// il file .json contiene tutti gli store così come sono. È il formato più
// affidabile per il ripristino; l'Excel resta per la consultazione umana.
export const esportaJSON = async () => {
  const dati = { _formato: 'finanze-backup', _versione: 1, _data: new Date().toISOString() };
  for (const s of STORE_DATI) dati[s] = await dbAll(s);
  const blob = new Blob([JSON.stringify(dati)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const oggi = new Date();
  a.href = url;
  a.download = `backup_finanze_${String(oggi.getDate()).padStart(2, '0')}-${String(oggi.getMonth() + 1).padStart(2, '0')}-${oggi.getFullYear()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};

// Import JSON, RESILIENTE come l'import Excel: azzera e reimporta solo gli store
// presenti nel file (con dati); gli altri vengono preservati.
export const importaJSON = async (file) => {
  const testo = await file.text();
  const dati = JSON.parse(testo);
  if (dati._formato !== 'finanze-backup') throw new Error('File non riconosciuto come backup Finanze');
  const pieno = (s) => Array.isArray(dati[s]) && dati[s].length > 0;
  const preservati = STORE_DATI.filter(s => !pieno(s));
  await dbSostituisci(Object.fromEntries(STORE_DATI.filter(pieno).map(s => [s, dati[s]])));
  await refreshAll();
  // backup di prima degli strumenti: migrazione rifatta su questi dati
  try { await dopoRipristino(dati); } catch (e) { console.error('Allineamento strumenti dopo il ripristino non riuscito:', e); }
  return { movimenti: (dati.movimenti || []).length, preservati };
};

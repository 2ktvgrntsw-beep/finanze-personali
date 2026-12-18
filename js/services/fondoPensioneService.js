// fondoPensioneService.js — Il fondo pensione come CONTO del patrimonio.
//
// DUE MONDI CHE NON SI PARLAVANO. Fino alla 3.49 il fondo pensione viveva solo nella
// sezione Stipendi, calcolato dalle buste paga (TFR, quota tua, quota datore); fra i
// conti non c'era. Un versamento VOLONTARIO registrato come trasferimento verso un
// conto del fondo non arrivava né al totale versato né alla barra della deduzione,
// e il patrimonio ignorava tutti i contributi versati.
//
// IL MODELLO. Un conto di tipo 'investimenti' segnato `fondoPensione: true` è il fondo.
// Il suo valore =
//     contributi dalle buste fino al mese indicato (TFR + quota tua + quota datore)
//   + quello che vale come conto investimento (i versamenti volontari: trasferimenti
//     verso il conto, gestiti dagli strumenti come per ogni altro investimento).
// Calcolato, mai copiato: le buste restano la fonte unica dei contributi, e se ne
// correggi una il conto si aggiorna da solo.
//
// PERCHÉ LO STORICO DEL PATRIMONIO VA CORRETTO. La serie si ricostruisce a ritroso dal
// netto di oggi togliendo entrate e spese di ogni mese. I contributi in busta non sono
// movimenti (lo stipendio arriva già al netto), quindi senza correzione il fondo
// varrebbe quanto oggi anche nel primo anno. Si sottrae, mese per mese, quello che non era
// ancora stato versato. I volontari invece sono trasferimenti interni: il patrimonio
// non cambia quando li fai, e la serie è già giusta.
//
// NON È LIQUIDO. Il fondo si usa alla pensione: resta fuori dal patrimonio liquido e
// dall'obiettivo di liquidità (pseudo-tipo 'previdenza' negli esclusi).

import { dbAdd, dbGet } from '../core/db.js';
import { state, refreshAll } from '../core/store.js';
import { round2, todayISO } from '../core/utils.js';

export const ESCLUDI_PREVIDENZA = 'previdenza';
const FLAG_COLLEGAMENTO = 'fondo_pensione_collegato_v1';

export const contoFondo = () => state.conti.find(c => c.fondoPensione === true && c.attivo !== false) || null;
export const eContoFondo = (c) => !!c && c.fondoPensione === true;

// Contributi di una busta al fondo: TFR devoluto + quota tua + quota datore.
export const contributiBusta = (b) => round2((b.tfr_a_fondo_pensione || 0) + (b.cometa_dipendente || 0) + (b.cometa_azienda || 0));
const _meseBusta = (b) => `${b.anno}-${String(b.mese).padStart(2, '0')}`;

// Contributi dalle buste per mese 'AAAA-MM' (per i grafici).
export const contributiBustePerMese = () => {
  const out = {};
  for (const b of state.stipendi) { const am = _meseBusta(b); out[am] = round2((out[am] || 0) + contributiBusta(b)); }
  return out;
};

// Contributi dalle buste cumulati fino al mese 'AAAA-MM' incluso (default: oggi).
export const contributiBusteFino = (am = todayISO().slice(0, 7)) =>
  round2(state.stipendi.reduce((s, b) => s + (_meseBusta(b) <= am ? contributiBusta(b) : 0), 0));

// Versamenti volontari: trasferimenti che ENTRANO nel conto del fondo.
export const versamentiVolontari = (anno = null) => {
  const c = contoFondo();
  if (!c) return [];
  return state.movimenti.filter(m => m.tipo === 'trasferimento' && m.contoDest === c.nome
    && (anno == null || m.data.startsWith(String(anno))));
};
export const volontariTotale = (anno = null) => round2(versamentiVolontari(anno).reduce((s, m) => s + m.imp, 0));

// Versato al fondo fino alla data 'AAAA-MM-GG': contributi delle buste fino a quel mese
// + versamenti volontari fino a quel giorno (versato, non valore di mercato).
export const versatoFondoA = (data = todayISO()) => round2(contributiBusteFino(data.slice(0, 7))
  + versamentiVolontari().filter(m => m.data <= data).reduce((s, m) => s + m.imp, 0));

// Decisione pura del collegamento automatico (una volta sola, poi decide l'utente):
// se nessun conto è già il fondo, e c'è UN solo conto investimenti attivo che si
// chiama Cometa o "fondo pensione", è quello.
export const contoDaCollegare = (conti) => {
  if (conti.some(c => c.fondoPensione === true)) return null;
  const cand = conti.filter(c => c.tipo === 'investimenti' && c.attivo !== false && /cometa|fondo\s*pension/i.test(c.nome || ''));
  return cand.length === 1 ? cand[0] : null;
};

export const collegaFondoSeNecessario = async () => {
  if (await dbGet('meta', FLAG_COLLEGAMENTO)) return false;
  if (state.conti.some(c => c.fondoPensione === true)) {
    await dbAdd('meta', { chiave: FLAG_COLLEGAMENTO, valore: todayISO() });
    return false;
  }
  const c = contoDaCollegare(state.conti);
  if (!c) return false;   // nessun conto adatto (ancora): si riprova al prossimo avvio
  await dbAdd('conti', { ...c, fondoPensione: true });
  await dbAdd('meta', { chiave: FLAG_COLLEGAMENTO, valore: todayISO() });
  await refreshAll();
  return true;
};

// Segna (o toglie) un conto come fondo pensione. Uno solo alla volta. Da qui in poi
// decide l'utente: il collegamento automatico non interviene più.
export const impostaFondoPensione = async (id, attivo) => {
  for (const c of state.conti) {
    const vuole = attivo && c.id === id;
    if ((c.fondoPensione === true) !== vuole && (c.id === id || c.fondoPensione === true)) {
      await dbAdd('conti', { ...c, fondoPensione: vuole });
    }
  }
  await dbAdd('meta', { chiave: FLAG_COLLEGAMENTO, valore: todayISO() });
  await refreshAll();
};

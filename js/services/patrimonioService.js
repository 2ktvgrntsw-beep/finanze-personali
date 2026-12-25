// patrimonioService.js — Calcolo del patrimonio netto e della sua composizione.

import { dbAdd } from '../core/db.js';
import { state, refreshAll } from '../core/store.js';
import { uid, round2, annomese, todayISO, oggiAnnomese } from '../core/utils.js';
import { saldoStimato, contiPerTipo } from './contiService.js';
import { debitoTotaleResiduo } from './prestitiService.js';
import { contoFondo, contributiBusteFino, ESCLUDI_PREVIDENZA } from './fondoPensioneService.js';

// Valore del fondo pensione da togliere quando 'previdenza' è fra gli esclusi (e il
// fondo non è già fuori perché sono esclusi tutti gli investimenti).
const _fondoEscluso = (escludiTipi) => {
  const f = contoFondo();
  if (!f || !escludiTipi.includes(ESCLUDI_PREVIDENZA) || escludiTipi.includes('investimenti')) return 0;
  return saldoStimato(f);
};

// Composizione delle attività per tipologia (liquidita/risparmio/investimenti/asset)
export const composizioneAttivita = () => {
  const perTipo = contiPerTipo();
  const out = [];
  for (const tipo of ['asset', 'investimenti', 'risparmio', 'liquidita']) {
    const conti = perTipo[tipo] || [];
    if (!conti.length) continue;
    const totale = round2(conti.reduce((s, c) => s + saldoStimato(c), 0));
    out.push({ tipo, totale, conti });
  }
  return out;
};

export const totaleAttivita = (escludiTipi = []) => composizioneAttivita().filter(r => !escludiTipi.includes(r.tipo)).reduce((s, r) => s + r.totale, 0)
  - _fondoEscluso(escludiTipi);
// se escludo gli asset (la casa), escludo anche il mutuo ad essa legato
export const totalePassivita = (escludiTipi = []) => debitoTotaleResiduo(escludiTipi.includes('asset'));

// Patrimonio LIQUIDO: liquidità + risparmio + investimenti (esclude i beni/asset come
// la casa, non liquidabili nell'immediato). È la base per l'obiettivo annuale.
// Il fondo pensione resta fuori: si usa solo alla pensione.
export const patrimonioLiquido = () => composizioneAttivita()
  .filter(r => r.tipo !== 'asset')
  .reduce((s, r) => s + r.totale, 0) - _fondoEscluso([ESCLUDI_PREVIDENZA]);

// Netto di una rilevazione salvata. Quelle fatte prima che il fondo fosse fra i conti
// non lo contengono: gli si aggiungono i contributi dalle buste versati fino a quel
// mese, così lo storico non fa un salto finto il giorno in cui colleghi il fondo.
export const nettoSnapshot = (s) => {
  if (s.fondoIncluso || !contoFondo()) return s.netto;
  return round2(s.netto + contributiBusteFino(s.annomese));
};

export const patrimonioNetto = (escludiTipi = []) => round2(totaleAttivita(escludiTipi) - totalePassivita(escludiTipi));

// --- Snapshot mensili (per il delta e lo storico patrimoniale) ---
export const salvaSnapshotMese = async () => {
  const am = annomese(todayISO());
  const netto = patrimonioNetto();
  await dbAdd('snapshot', {
    id: am,                    // uno per mese (sovrascrive se rieseguito nello stesso mese)
    annomese: am,
    data: todayISO(),
    netto,
    attivita: round2(totaleAttivita()),
    passivita: round2(totalePassivita()),
    fondoIncluso: !!contoFondo(),   // il netto contiene già il fondo pensione
  });
  await refreshAll();
};

export const snapshotMeseMancante = () => {
  const am = annomese(todayISO());
  return !state.snapshot.some(s => s.annomese === am);
};

// Delta del netto rispetto allo snapshot del mese precedente (se esiste)
export const deltaNettoMese = () => {
  if (!state.snapshot.length) return null;
  const ordinati = [...state.snapshot].sort((a, b) => a.annomese.localeCompare(b.annomese));
  const ultimo = ordinati[ordinati.length - 1];
  const nettoAttuale = patrimonioNetto();
  return round2(nettoAttuale - nettoSnapshot(ultimo));
};

// Serie storica del patrimonio per il grafico a linea.
// Combina due fonti, distinte visivamente:
//  - STIMA: ricostruita a ritroso dai movimenti (entrate - uscite), a partire dal netto
//    attuale, per avere una linea storica già popolata fin dal primo giorno.
//  - REALE: gli snapshot mensili effettivamente salvati dall'utente ("rilevazioni").
// Ritorna { punti: [{annomese, valore, stima}], primoReale }.
// ── Memoizzazione: la serie itera TUTTI i movimenti (migliaia) a ogni chiamata,
// ma i dati cambiano solo dopo un refreshAll (che riassegna gli array dello state).
// Cache per (identità array movimenti/conti/snapshot + tipi esclusi): con anni di
// dati evita ricalcoli O(n) a ogni apertura di Patrimonio o toggle del filtro. ──
let _cacheSerie = { movs: null, conti: null, snap: null, stip: null, chiavi: new Map() };

export const serieStoricoPatrimonio = (escludiTipi = []) => {
  const chiave = escludiTipi.slice().sort().join(',');
  if (_cacheSerie.movs === state.movimenti && _cacheSerie.conti === state.conti &&
      _cacheSerie.snap === state.snapshot && _cacheSerie.stip === state.stipendi && _cacheSerie.chiavi.has(chiave)) {
    return _cacheSerie.chiavi.get(chiave);
  }
  if (_cacheSerie.movs !== state.movimenti || _cacheSerie.conti !== state.conti || _cacheSerie.snap !== state.snapshot || _cacheSerie.stip !== state.stipendi) {
    _cacheSerie = { movs: state.movimenti, conti: state.conti, snap: state.snapshot, stip: state.stipendi, chiavi: new Map() };
  }
  const out = _serieStoricoCalcolo(escludiTipi);
  _cacheSerie.chiavi.set(chiave, out);
  return out;
};

const _serieStoricoCalcolo = (escludiTipi = []) => {
  const nettoOggi = patrimonioNetto(escludiTipi);

  // flusso netto mensile (entrate - spese; i trasferimenti sono interni)
  // se escludo un tipo, i flussi restano gli stessi (il flusso è entrate/spese, non per conto)
  // Con un filtro, un trasferimento fra un conto INCLUSO e uno ESCLUSO sposta soldi
  // dentro/fuori dal perimetro: conta come flusso. Fino alla 3.49 i trasferimenti erano
  // sempre ignorati, e lo storico filtrato (es. senza investimenti, o il liquido senza
  // fondo pensione) restava sbagliato di tutti i versamenti fatti da allora.
  const fondo = contoFondo();
  const esclusi = new Set(state.conti
    .filter(c => escludiTipi.includes(c.tipo) || (fondo && c.id === fondo.id && escludiTipi.includes(ESCLUDI_PREVIDENZA)))
    .map(c => c.nome));
  const flussoMese = {};
  for (const m of state.movimenti) {
    const am = m.annomese || m.data.slice(0, 7);
    if (m.tipo === 'entrata') flussoMese[am] = (flussoMese[am] || 0) + m.imp;
    else if (m.tipo === 'spesa') flussoMese[am] = (flussoMese[am] || 0) - m.imp;
    else if (m.tipo === 'trasferimento' && esclusi.size) {
      const daFuori = esclusi.has(m.conto), versoFuori = esclusi.has(m.contoDest);
      if (!daFuori && versoFuori) flussoMese[am] = (flussoMese[am] || 0) - m.imp;
      else if (daFuori && !versoFuori) flussoMese[am] = (flussoMese[am] || 0) + m.imp;
    }
  }
  // Si ferma al mese in corso: i movimenti gia' datati piu' avanti sono dentro il saldo di
  // oggi (scelta dell'utente), quindi contano come flusso di questo mese, non come un
  // punto del grafico nel futuro.
  const meseCorrente = oggiAnnomese();
  for (const am of Object.keys(flussoMese)) {
    if (am <= meseCorrente) continue;
    flussoMese[meseCorrente] = (flussoMese[meseCorrente] || 0) + flussoMese[am];
    delete flussoMese[am];
  }
  const mesi = Object.keys(flussoMese).sort();
  if (!mesi.length) return { punti: [], primoReale: null };

  const tuttiMesi = Array.from(new Set([...mesi, meseCorrente])).sort();

  // Asset con data di possesso: il loro valore va SOTTRATTO dalla stima nei mesi
  // precedenti al possesso. Se il tipo 'asset' è escluso, non li consideriamo affatto.
  const assetDatati = escludiTipi.includes('asset') ? [] : state.conti.filter(c => c.tipo === 'asset' && c.possessoData);

  // Fondo pensione nel netto: i contributi in busta non sono movimenti, quindi nei mesi
  // passati va tolto quello che non era ancora stato versato.
  const fondoNelNetto = contoFondo() && !escludiTipi.includes('investimenti') && !escludiTipi.includes(ESCLUDI_PREVIDENZA);
  const busteOggi = fondoNelNetto ? contributiBusteFino() : 0;

  const stima = {};
  let valore = nettoOggi;
  for (let i = tuttiMesi.length - 1; i >= 0; i--) {
    const am = tuttiMesi[i];
    // se un asset non era ancora posseduto in questo mese, il suo valore non c'era
    let correzioneAsset = 0;
    for (const a of assetDatati) {
      const meseAcq = a.possessoData.slice(0, 7);
      if (am < meseAcq) correzioneAsset += (a.saldo_iniziale || 0);
    }
    const correzioneFondo = fondoNelNetto ? busteOggi - contributiBusteFino(am) : 0;
    stima[am] = round2(valore - correzioneAsset - correzioneFondo);
    valore = valore - (flussoMese[am] || 0);
  }

  const realeByMese = {};
  const filtrato = escludiTipi.length > 0;
  if (!filtrato) { for (const s of state.snapshot) realeByMese[s.annomese] = nettoSnapshot(s); }
  const primoReale = filtrato ? null : (Object.keys(realeByMese).sort()[0] || null);

  const punti = tuttiMesi.map(am => ({
    annomese: am,
    // il mese in corso e' sempre il netto di OGGI: una rilevazione salvata il 2 del mese
    // fermava li' la linea, sotto al totale scritto in testa alla pagina (4.0)
    valore: realeByMese[am] !== undefined && am !== meseCorrente ? realeByMese[am] : stima[am],
    stima: realeByMese[am] === undefined && am !== meseCorrente,
  }));

  return { punti, primoReale };
};

// Patrimonio LIQUIDO a fine anno (per lo storico obiettivi): l'ultimo punto
// disponibile dell'anno nella serie storica senza gli asset. Per l'anno in corso
// è il valore attuale.
export const liquidoFineAnno = (anno) => {
  const { punti } = serieStoricoPatrimonio(['asset', ESCLUDI_PREVIDENZA]);
  const dellAnno = punti.filter(p => p.annomese.startsWith(String(anno)));
  if (!dellAnno.length) return null;
  return dellAnno[dellAnno.length - 1].valore;
};

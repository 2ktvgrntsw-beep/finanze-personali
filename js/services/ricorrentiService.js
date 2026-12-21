// ricorrentiService.js — Ricorrenze e regole automatiche (accantonamenti).
// Una "ricorrenza" genera automaticamente movimenti alle scadenze. Le "regole
// automatiche" sono ricorrenze speciali per gli accantonamenti (es. 20€/giorno su
// deposito, PAC settimanale, ricarica a soglia) — parametrizzabili e modificabili.

import { dbAdd, dbDelete, dbGet } from '../core/db.js';
import { state, refreshAll } from '../core/store.js';
import { uid, round2, todayISO } from '../core/utils.js';
import { saveMovimento } from './movimentiService.js';
import { saldoStimato } from './contiService.js';
import { statoPrestito } from './prestitiService.js';

export const FREQUENZE = ['giornaliera', 'settimanale', 'mensile', 'annuale'];

// --- CRUD ricorrenti ---
export const saveRicorrente = async (r) => {
  const dataInizio = r.dataInizio || r.prossima || todayISO();
  const obj = {
    id: r.id || uid(),
    nome: r.nome || r.desc || 'Ricorrenza',
    tipo: r.tipo || 'spesa',
    frequenza: r.frequenza || 'mensile',
    giorno: r.giorno || null,          // giorno del mese (mensile) o della settimana (settimanale)
    imp: round2(r.imp || 0),
    macro: r.macro || '', cat: r.cat || '', sub: r.sub || '',
    conto: r.conto || '', contoDest: r.contoDest || '',
    strumentoId: r.strumentoId || null,   // trasferimenti verso un investimento
    tag: r.tag || [],
    desc: r.desc || '',
    // per le regole a soglia
    modalita: r.modalita || 'fisso',   // 'fisso' | 'soglia'
    soglia: r.soglia || null,
    isRegola: r.isRegola === true,     // true = regola automatica (accantonamento)
    attiva: r.attiva !== false,
    // inizio / fine
    dataInizio,
    fineTipo: r.fineTipo || 'mai',     // 'mai' | 'data' | 'conteggio'
    fineData: r.fineData || null,      // se fineTipo === 'data'
    fineConteggio: r.fineConteggio || null,  // se fineTipo === 'conteggio' (numero di occorrenze)
    generati: r.generati || 0,         // quante occorrenze già generate (per il conteggio)
    ultimaGenerazione: r.ultimaGenerazione || null,
    prossima: r.prossima || dataInizio,
    // collegamento con mutuo/finanziamento e provenienza: vanno SEMPRE preservati,
    // altrimenti modificando la ricorrenza si spezza il legame col prestito
    // e la sincronizzazione successiva ne creerebbe un doppione.
    origineMutuo: r.origineMutuo || null,
    origine: r.origine || '',
  };
  await dbAdd('ricorrenti', obj);
  await refreshAll();
  return obj;
};

export const deleteRicorrente = async (id) => { await dbDelete('ricorrenti', id); await refreshAll(); };

// Calcola la data della prossima occorrenza dopo una certa data
export const prossimaData = (dataISO, frequenza, giornoVoluto = null) => {
  const [y, m, g] = dataISO.split('-').map(Number);
  if (frequenza === 'giornaliera' || frequenza === 'settimanale') {
    const d = new Date(y, m - 1, g + (frequenza === 'giornaliera' ? 1 : 7));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  if (frequenza === 'annuale') {
    const maxG = new Date(y + 1, m, 0).getDate();   // gestisce 29 feb
    return `${y + 1}-${String(m).padStart(2, '0')}-${String(Math.min(g, maxG)).padStart(2, '0')}`;
  }
  // mensile: giorno voluto, o ULTIMO del mese se non esiste (31 gen -> 28 feb, non 3 mar).
  // Se il mese prima l'aveva accorciato (28 feb) si torna al giorno voluto (31 mar).
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const maxG = new Date(ny, nm, 0).getDate();
  const accorciato = giornoVoluto > g && g === new Date(y, m, 0).getDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(accorciato ? giornoVoluto : g, maxG)).padStart(2, '0')}`;
};

// Genera i movimenti per tutte le ricorrenze scadute fino a oggi.
// Rispetta la data di fine (per data o per numero di occorrenze). I movimenti vengono
// creati SOLO quando la scadenza è effettivamente arrivata (<= oggi), mai in anticipo.
export const generaScaduti = async () => {
  const oggi = todayISO();
  let generati = 0;

  for (const r of state.ricorrenti) {
    if (r.attiva === false) continue;
    let cursore = r.prossima || r.ultimaGenerazione || r.dataInizio || oggi;
    let contatore = r.generati || 0;
    let guard = 0;

    while (cursore <= oggi && guard < 1000) {
      guard++;
      // controllo fine per DATA
      if (r.fineTipo === 'data' && r.fineData && cursore > r.fineData) break;
      // controllo fine per CONTEGGIO
      if (r.fineTipo === 'conteggio' && r.fineConteggio && contatore >= r.fineConteggio) break;

      let importo = r.imp;
      // Regola a soglia: importo = quanto serve per riportare il conto alla soglia
      if (r.modalita === 'soglia' && r.soglia && r.contoDest) {
        const dest = state.conti.find(c => c.nome === r.contoDest);
        if (dest) {
          const attuale = saldoStimato(dest);
          importo = round2(Math.max(0, r.soglia - attuale));
        }
      }

      if (importo > 0) {
        // CHIAVE DI IDEMPOTENZA: id deterministico ricorrenza+data. Se per qualsiasi
        // motivo la generazione ripartisse dallo stesso punto (reset di 'prossima',
        // doppio avvio, bug futuro), il movimento esiste già e NON viene duplicato.
        const idGen = `gen-${r.id}-${cursore}`;
        const esiste = await dbGet('movimenti', idGen);
        if (!esiste) {
          await saveMovimento({
            id: idGen,
            data: cursore, tipo: r.tipo, imp: importo,
            macro: r.macro, cat: r.cat, sub: r.sub,
            conto: r.conto, contoDest: r.contoDest, tag: r.tag, strumentoId: r.strumentoId || null,
            desc: r.desc || r.nome, note: 'Generato da ricorrenza', origine: 'ricorrenza',
          });
          generati++;
        }
        contatore++;
      }
      cursore = prossimaData(cursore, r.frequenza, r.giorno || Number((r.dataInizio || cursore).slice(8, 10)));
    }
    // aggiorna la prossima scadenza e il contatore della ricorrenza
    await dbAdd('ricorrenti', { ...r, prossima: cursore, generati: contatore, ultimaGenerazione: oggi });
  }

  if (generati > 0) await refreshAll();
  return generati;
};

// Totale "impegnato" al mese (normalizza tutte le frequenze a valore mensile)
export const impegnatoMensile = () => {
  let tot = 0;
  for (const r of state.ricorrenti) {
    if (r.attiva === false) continue;
    if (r.tipo === 'entrata') continue;   // conto solo uscite/accantonamenti
    let mensile = r.imp;
    if (r.frequenza === 'giornaliera') mensile = r.imp * 30;
    else if (r.frequenza === 'settimanale') mensile = r.imp * 4.33;
    else if (r.frequenza === 'annuale') mensile = r.imp / 12;
    tot += mensile;
  }
  return round2(tot);
};

export const ricorrentiAttive = () => state.ricorrenti.filter(r => r.attiva !== false)
  .sort((a, b) => b.imp - a.imp);

// Aggiorna i movimenti PASSATI generati da una ricorrenza (opzione "anche le passate").
// Li riconosce per corrispondenza di classificazione (macro/cat/sub/tipo) e descrizione.
export const aggiornaMovimentiDaRicorrenza = async (ricorrenza, patch) => {
  const { dbBulkPut } = await import('../core/db.js');
  const daAggiornare = state.movimenti.filter(m =>
    m.tipo === ricorrenza.tipo &&
    m.macro === ricorrenza.macro &&
    m.cat === (ricorrenza.cat || '') &&
    m.sub === (ricorrenza.sub || '') &&
    (ricorrenza.desc ? m.desc === ricorrenza.desc : true)
  ).map(m => ({
    ...m,
    imp: patch.imp !== undefined ? round2(patch.imp) : m.imp,
    desc: patch.desc !== undefined ? patch.desc : m.desc,
  }));
  if (daAggiornare.length) await dbBulkPut('movimenti', daAggiornare);
  await refreshAll();
  return daAggiornare.length;
};


// ─── riepilogo per la pagina Ricorrenti (3.78) ───────────────────────────────
const VOLTE_ANNO = { giornaliera: 365, settimanale: 52, mensile: 12, annuale: 1 };
// Quanto costa una ricorrenza in un anno intero
export const costoAnnuo = (r) => round2(r.imp * (VOLTE_ANNO[r.frequenza] || 12));
// Abbonamenti e bollette: le spese ricorrenti che NON sono rate di un prestito
export const eRataPrestito = (r) => !!r.origineMutuo;
export const costoAnnuoAbbonamenti = (ric = ricorrentiAttive()) =>
  round2(ric.filter(r => r.tipo === 'spesa' && !eRataPrestito(r)).reduce((s, r) => s + costoAnnuo(r), 0));

// Prossima data, numero della prossima rata (se la ricorrenza ha una fine) e data di fine.
// Le rate di mutuo e finanziamenti si contano sul piano del prestito, le altre sul
// numero di occorrenze gia' generate.
export const infoRicorrenza = (r) => {
  let rata = null, fino = null;
  if (eRataPrestito(r)) {
    const mutuo = r.origineMutuo === 'mutuo-principale';
    const p = mutuo ? state.mutuo : (state.finanziamenti || []).find(f => f.id === r.origineMutuo);
    const st = p ? statoPrestito(p, mutuo ? (state.eventiMutuo || []) : []) : null;
    if (st) { rata = { n: Math.min(st.ratePagate + 1, st.rateTotali), di: st.rateTotali }; fino = st.dataFine; }
  } else if (r.fineTipo === 'conteggio' && r.fineConteggio) {
    rata = { n: Math.min((r.generati || 0) + 1, r.fineConteggio), di: r.fineConteggio };
  } else if (r.fineTipo === 'data' && r.fineData) {
    fino = r.fineData;
  }
  return { prossima: r.prossima || r.dataInizio || null, rata, fino };
};

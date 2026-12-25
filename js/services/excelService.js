// excelService.js — Backup ed export/import Excel COMPLETO per recovery.
// Regola fondamentale: tutto ciò che si esporta si deve poter reimportare (simmetria).
// Dalla 4.0 copre TUTTI gli store del backup (STORE_DATI) e tutti i campi: quelli che non
// hanno una colonna leggibile viaggiano in colonne col loro nome (vedi "colonne grezze").
// Un test esporta e rilegge il backup di prova e pretende dati identici.

import { CHIAVE_ASPETTO, leggiAspetto, scriviAspetto } from './aspettoService.js';
import { state, refreshAll } from '../core/store.js';
import { dbAll, dbSostituisci } from '../core/db.js';
import { uid, round2, annomese, parseDataEU } from '../core/utils.js';
import { righeFisco, fiscoDaRighe } from '../core/fiscoDati.js';
import { STORE_DATI } from './backupService.js';
import { dopoRipristino } from './strumentiService.js';

const XLSX = () => window.XLSX;

// SheetJS (880 KB) si carica solo quando serve (export/import Excel): prima della 3.61
// era uno <script> in index.html, scaricato e interpretato a ogni avvio. Il service
// worker la mette in cache all'installazione, quindi funziona anche offline.
export const URL_XLSX = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
let _caricamento = null;
export const caricaXlsx = () => {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!_caricamento) {
    _caricamento = new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = URL_XLSX;
      s.onload = () => (window.XLSX ? ok(window.XLSX) : ko(new Error('Libreria Excel non valida')));
      s.onerror = () => { _caricamento = null; s.remove(); ko(new Error('Libreria Excel non raggiungibile')); };
      document.head.appendChild(s);
    });
  }
  return _caricamento;
};
const b = (v) => v === true || v === 'true' || v === 1 || v === '1' || v === 'VERO' || v === 'SI';


// --- Colonne grezze ---
// Una cella di Excel tiene solo testo, numeri e vero/falso, fino a 32.767 caratteri.
// Vuota = il campo non c'e'. Il resto (nullo, testo vuoto, elenchi, oggetti) si scrive in
// JSON; un testo che sembrerebbe JSON anche lui, cosi' rileggendo non ci si sbaglia mai.
const MAX_CELLA = 30000;
const _sembraJSON = (t) => t === 'null' || /^[[{"]/.test(t);
const _aCella = (v) => (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v !== '' && !_sembraJSON(v))
  ? v : JSON.stringify(v));
const _daCella = (v) => (typeof v === 'string' && _sembraJSON(v) ? JSON.parse(v) : v);

// i campi di un record non ancora detti dalle colonne leggibili (`coperti`)
export const colonneGrezze = (r, coperti = []) => {
  const out = {};
  for (const [k, v] of Object.entries(r)) {
    if (v === undefined || coperti.includes(k)) continue;
    const c = _aCella(v);
    if (typeof c !== 'string' || c.length <= MAX_CELLA) { out[k] = c; continue; }
    for (let i = 0; i * MAX_CELLA < c.length; i++) out[i ? `${k}#${i + 1}` : k] = c.slice(i * MAX_CELLA, (i + 1) * MAX_CELLA);
  }
  return out;
};
// ...e ritorno. `saltate`: le colonne leggibili, gia' lette per conto loro
export const daColonneGrezze = (riga, saltate = []) => {
  const testi = {};
  for (const [k, v] of Object.entries(riga)) {
    if (v === '' || v == null || saltate.includes(k) || k.startsWith('__')) continue;
    const base = k.replace(/#\d+$/, '');
    testi[base] = base in testi ? testi[base] + v : v;
  }
  return Object.fromEntries(Object.entries(testi).map(([k, v]) => [k, _daCella(v)]));
};
// Gli store senza colonne leggibili: foglio e campo chiave (una riga senza chiave si scarta)
const FOGLI_GREZZI = {
  regole: ['Regole', 'id'], snapshot: ['Rilevazioni', 'id'], suggerimenti: ['Suggerimenti', 'chiave'],
  obiettivi: ['Obiettivi', 'anno'], panieri: ['Panieri', 'id'], stipendi: ['Buste paga', 'id'],
  consumiMensili: ['Consumi', 'id'], strumenti: ['Strumenti', 'id'],
};
// I campi che hanno gia' una colonna leggibile, store per store
const COPERTI = {
  movimenti: ['data', 'annomese', 'tipo', 'macro', 'cat', 'sub', 'conto', 'contoDest', 'tag', 'desc', 'note', 'imp', 'origine'],
  conti: ['nome', 'tipo', 'saldo_iniziale', 'data_saldo', 'possessoData', 'note', 'attivo', 'fondoPensione'],
  categorie: ['macro', 'cat', 'sub', 'icona'], tag: ['nome', 'colore'],
  ricorrenti: ['nome', 'tipo', 'frequenza', 'giorno', 'imp', 'macro', 'cat', 'sub', 'conto', 'contoDest', 'tag', 'desc', 'modalita', 'soglia',
    'isRegola', 'attiva', 'dataInizio', 'prossima', 'fineTipo', 'fineData', 'fineConteggio', 'generati', 'origine'],
  mutuo: ['id', 'nome', 'banca', 'importo_iniziale', 'tasso', 'durata_mesi', 'rata', 'data_inizio', 'giorno_addebito', 'quota_utente', 'conto', 'macro', 'cat', 'sub', 'generaRicorrenza'],
  finanziamenti: ['nome', 'importo_iniziale', 'tasso', 'durata_mesi', 'rata', 'data_inizio', 'giorno_addebito', 'quota_utente', 'conto', 'macro', 'cat', 'sub', 'generaRicorrenza', 'attivo'],
  eventiMutuo: ['tipo', 'importo', 'data', 'riferimento'],
  bollette: ['id', 'numero', 'dal', 'al', 'giorni', 'fornitore', 'offerta', 'tariffa', 'kwhTot', 'kwhF1', 'kwhF2', 'kwhF3', 'totale', 'materia',
    'trasporto', 'oneri', 'accise', 'iva', 'canone', 'bonus', 'altri', 'completa', 'note'],
};

// --- EXPORT (backup completo) ---
// I fogli del file, [{ nome, righe }]: funzione pura, `dati` = { store: [record] }.
export const fogliBackup = (dati) => {
  const fogli = [];
  const sheet = (nome, righe) => fogli.push([nome, righe]);
  const _g = (store, r) => colonneGrezze(r, COPERTI[store]);

  // Movimenti
  sheet('Movimenti', (dati.movimenti || []).map(m => ({
    Data: m.data, Tipo: m.tipo, Macro: m.macro, Categoria: m.cat, Sottocategoria: m.sub,
    Conto: m.conto, ContoDest: m.contoDest, Tag: (m.tag || []).join(', '),
    Descrizione: m.desc, Note: m.note, Importo: m.imp, Origine: m.origine || 'utente', ..._g('movimenti', m),
  })));

  // Conti (con dataPossesso per gli asset)
  sheet('Conti', (dati.conti || []).map(c => ({
    Nome: c.nome, Tipo: c.tipo, SaldoIniziale: c.saldo_iniziale, DataSaldo: c.data_saldo,
    DataPossesso: c.possessoData || '', Note: c.note, Attivo: c.attivo !== false,
    FondoPensione: c.fondoPensione === true, ..._g('conti', c),
  })));

  // Categorie
  sheet('Categorie', (dati.categorie || []).map(c => ({ Macro: c.macro, Categoria: c.cat, Sottocategoria: c.sub, Icona: c.icona || '', ..._g('categorie', c) })));

  // Tag
  sheet('Tag', (dati.tag || []).map(t => ({ Nome: t.nome, Colore: t.colore || '', ..._g('tag', t) })));

  // Ricorrenti (TUTTI i campi, incluse date inizio/fine)
  sheet('Ricorrenti', (dati.ricorrenti || []).map(r => ({
    Nome: r.nome, Tipo: r.tipo, Frequenza: r.frequenza, Giorno: r.giorno || '', Importo: r.imp,
    Macro: r.macro, Categoria: r.cat, Sottocategoria: r.sub, Conto: r.conto, ContoDest: r.contoDest,
    Tag: (r.tag || []).join(', '), Descrizione: r.desc,
    Modalita: r.modalita, Soglia: r.soglia || '', IsRegola: r.isRegola === true,
    Attiva: r.attiva !== false, DataInizio: r.dataInizio || '', Prossima: r.prossima || '',
    FineTipo: r.fineTipo || 'mai', FineData: r.fineData || '', FineConteggio: r.fineConteggio || '',
    Generati: r.generati || 0, Origine: r.origine || '', ..._g('ricorrenti', r),
  })));

  // Mutuo
  const m = (dati.mutuo || [])[0];
  if (m) {
    sheet('Mutuo', Object.entries({
      Nome: m.nome, Banca: m.banca, ImportoIniziale: m.importo_iniziale, Tasso: m.tasso,
      DurataMesi: m.durata_mesi, Rata: m.rata, DataInizio: m.data_inizio, GiornoAddebito: m.giorno_addebito,
      QuotaUtente: m.quota_utente, Conto: m.conto, Macro: m.macro || 'Casa', Categoria: m.cat || '',
      Sottocategoria: m.sub || 'Rata Mutuo', GeneraRicorrenza: m.generaRicorrenza !== false, ..._g('mutuo', m),
    }).map(([Campo, Valore]) => ({ Campo, Valore })));
  }

  // Finanziamenti (uno per riga, con classificazione)
  sheet('Finanziamenti', (dati.finanziamenti || []).map(f => ({
    Nome: f.nome, ImportoIniziale: f.importo_iniziale, Tasso: f.tasso, DurataMesi: f.durata_mesi,
    Rata: f.rata, DataInizio: f.data_inizio, GiornoAddebito: f.giorno_addebito || 1, QuotaUtente: f.quota_utente,
    Conto: f.conto || '', Macro: f.macro || 'Casa', Categoria: f.cat || '', Sottocategoria: f.sub || '',
    GeneraRicorrenza: f.generaRicorrenza !== false, Attivo: f.attivo !== false, ..._g('finanziamenti', f),
  })));

  // Eventi mutuo (estinzioni)
  sheet('EventiMutuo', (dati.eventiMutuo || []).map(e => ({
    Tipo: e.tipo, Importo: e.importo, Data: e.data, Riferimento: e.riferimento || 'mutuo-principale', ..._g('eventiMutuo', e),
  })));

  // Bollette energia elettrica (sezione Energia)
  sheet('Bollette', (dati.bollette || []).map(b => ({
    ID: b.id, Numero: b.numero || '', Dal: b.dal, Al: b.al, Giorni: b.giorni,
    Fornitore: b.fornitore, Offerta: b.offerta || '', Tariffa: b.tariffa || '',
    ConsumoTot_kWh: b.kwhTot, F1_kWh: b.kwhF1, F2_kWh: b.kwhF2, F3_kWh: b.kwhF3,
    Totale: b.totale, MateriaEnergia: b.materia ?? '', Trasporto: b.trasporto ?? '',
    Oneri: b.oneri ?? '', Accise: b.accise ?? '', IVA: b.iva ?? '',
    CanoneRAI: b.canone ?? '', Bonus: b.bonus ?? '', AltriImporti: b.altri ?? '',
    Completa: b.completa ? 'Sì' : 'No', Note: b.note || '', ..._g('bollette', b),
  })));

  // Bisogni/desideri delle categorie, tetto dei desideri e obiettivi dei KPI (store 'natura')
  sheet('Natura', righeNatura(Object.fromEntries((dati.natura || []).map(n => [n.chiave, n.valore]))));

  // 730, CU e interventi in detrazione (store 'fisco'): una riga per record, le
  // detrazioni del 730 in colonne 'detr.*' (righeFisco/fiscoDaRighe di fiscoDati.js)
  sheet('Fisco', righeFisco(dati.fisco));

  // buste paga, strumenti, panieri, consumi, rilevazioni… (4.0: prima mancavano)
  for (const [store, [nome]] of Object.entries(FOGLI_GREZZI)) sheet(nome, (dati[store] || []).map(r => colonneGrezze(r)));
  return fogli;
};

export const esportaBackup = async () => {
  const dati = {};
  for (const s of STORE_DATI) dati[s] = await dbAll(s);
  const wb = XLSX().utils.book_new();
  for (const [nome, righe] of fogliBackup(dati)) {
    XLSX().utils.book_append_sheet(wb, XLSX().utils.json_to_sheet(righe.length ? righe : [{}]), nome);
  }
  const oggi = new Date();
  const nome = `backup_finanze_${String(oggi.getDate()).padStart(2, '0')}-${String(oggi.getMonth() + 1).padStart(2, '0')}-${oggi.getFullYear()}.xlsx`;
  XLSX().writeFile(wb, nome);
};

// --- Store 'natura' <-> foglio "Natura" (funzioni pure, testate) ---
// Le chiavi sono 'Macro›Cat' / 'Macro›Cat›Sub' con valore 'B' o 'D', più i numeri del
// tetto dei desideri e degli obiettivi dei KPI (chiavi che iniziano con '__').
export const righeNatura = (natura) => Object.entries(natura || {})
  .map(([chiave, valore]) => ({ Chiave: chiave, Valore: valore }));
export const naturaDaRighe = (righe) => righe
  .map(r => {
    const chiave = String(r.Chiave ?? '').trim();
    const grezzo = r.Valore;
    if (!chiave || grezzo === '' || grezzo == null) return null;
    if (chiave === CHIAVE_ASPETTO) return { chiave, valore: scriviAspetto(leggiAspetto(grezzo)) };
    if (chiave.startsWith('__')) {
      const n = parseFloat(String(grezzo).replace(',', '.'));
      return n > 0 ? { chiave, valore: round2(n) } : null;
    }
    const v = String(grezzo).trim().toUpperCase();
    return v === 'B' || v === 'D' ? { chiave, valore: v } : null;
  })
  .filter(Boolean);

// --- IMPORT (recovery completo, RESILIENTE tra versioni) ---
// Regola di robustezza: uno store viene azzerato e reimportato SOLO se il foglio
// corrispondente esiste nel file (con almeno una riga utile). Se il backup proviene
// da una versione precedente che non aveva quel foglio, i dati attuali di quello
// store vengono PRESERVATI invece di essere cancellati.
// I dati da scrivere e gli store da lasciare come sono: funzione pura, `leggi(nome)` = righe.
export const datiDaFogli = (leggi) => {
  // un foglio "esiste davvero" se è presente e ha almeno una riga con contenuto
  const haFoglio = (nome) => {
    const righe = leggi(nome);
    return righe.length > 0 && righe.some(r => Object.values(r).some(v => v !== '' && v !== null && v !== undefined));
  };

  // Solo gli store che il file copre davvero
  const mappaFogli = {
    movimenti: 'Movimenti', conti: 'Conti', categorie: 'Categorie', tag: 'Tag',
    ricorrenti: 'Ricorrenti', mutuo: 'Mutuo', finanziamenti: 'Finanziamenti', eventiMutuo: 'EventiMutuo',
    bollette: 'Bollette', natura: 'Natura', fisco: 'Fisco',
    ...Object.fromEntries(Object.entries(FOGLI_GREZZI).map(([s, [nome]]) => [s, nome])),
  };
  const preservati = Object.keys(mappaFogli).filter(s => !haFoglio(mappaFogli[s]));
  const nuovi = {};
  const metti = (store, righe) => { if (!preservati.includes(store)) nuovi[store] = righe; };
  // le colonne grezze di una riga: quelle leggibili cominciano sempre con la maiuscola
  const _g = (r) => daColonneGrezze(r, Object.keys(r).filter(k => /^[A-Z]/.test(k)));

  // Movimenti
  const movs = leggi('Movimenti').map((r, i) => {
    const data = parseDataEU(r.Data);
    return {
      id: 'imp' + i, data, annomese: annomese(data), tipo: (r.Tipo || 'spesa').toLowerCase(),
      macro: r.Macro || '', cat: r.Categoria || '', sub: r.Sottocategoria || '',
      conto: r.Conto || '', contoDest: r.ContoDest || '',
      tag: r.Tag ? String(r.Tag).split(',').map(s => s.trim()).filter(Boolean) : [],
      desc: r.Descrizione || '', note: r.Note || '',
      imp: round2(parseFloat(String(r.Importo).replace(',', '.')) || 0), origine: r.Origine || 'backup', ..._g(r),
    };
  });
  metti('movimenti', movs);

  // Conti
  metti('conti', leggi('Conti').map(r => ({
    // un file di prima della 4.0 non ha gli id: si tiene quello del conto con lo stesso nome,
    // altrimenti gli strumenti (che lo citano) restano orfani
    id: state._idxContoByNome[r.Nome]?.id || uid(), nome: r.Nome, tipo: r.Tipo || 'liquidita',
    saldo_iniziale: round2(parseFloat(String(r.SaldoIniziale).replace(',', '.')) || 0),
    data_saldo: parseDataEU(r.DataSaldo), possessoData: r.DataPossesso ? parseDataEU(r.DataPossesso) : '',
    note: r.Note || '', attivo: r.Attivo === '' ? true : b(r.Attivo),
    ...(r.FondoPensione !== undefined && r.FondoPensione !== '' && b(r.FondoPensione) ? { fondoPensione: true } : {}), ..._g(r),
  })).filter(c => c.nome));

  // Categorie
  metti('categorie', leggi('Categorie').map(r => ({ id: uid(), macro: r.Macro || '', cat: r.Categoria || '', sub: r.Sottocategoria || '', icona: r.Icona || '', attiva: true, ..._g(r) })).filter(c => c.macro));

  // Tag
  metti('tag', leggi('Tag').map(r => ({ id: uid(), nome: r.Nome, colore: r.Colore || '', ..._g(r) })).filter(t => t.nome));

  // Ricorrenti (TUTTI i campi)
  metti('ricorrenti', leggi('Ricorrenti').map(r => ({
    id: uid(), nome: r.Nome || 'Ricorrenza', tipo: (r.Tipo || 'spesa').toLowerCase(),
    frequenza: r.Frequenza || 'mensile', giorno: r.Giorno || null,
    imp: round2(parseFloat(String(r.Importo).replace(',', '.')) || 0),
    macro: r.Macro || '', cat: r.Categoria || '', sub: r.Sottocategoria || '',
    conto: r.Conto || '', contoDest: r.ContoDest || '',
    tag: r.Tag ? String(r.Tag).split(',').map(s => s.trim()).filter(Boolean) : [],
    desc: r.Descrizione || '', modalita: r.Modalita || 'fisso',
    soglia: r.Soglia !== '' ? round2(parseFloat(String(r.Soglia).replace(',', '.'))) : null,
    isRegola: b(r.IsRegola), attiva: r.Attiva === '' ? true : b(r.Attiva),
    dataInizio: r.DataInizio ? parseDataEU(r.DataInizio) : '', prossima: r.Prossima ? parseDataEU(r.Prossima) : '',
    fineTipo: r.FineTipo || 'mai', fineData: r.FineData ? parseDataEU(r.FineData) : null,
    fineConteggio: r.FineConteggio !== '' ? parseInt(r.FineConteggio) : null,
    generati: parseInt(r.Generati) || 0, origine: r.Origine || '', ..._g(r),
  })).filter(r => r.nome));

  // Mutuo (formato chiave/valore)
  const mutuoRows = leggi('Mutuo');
  if (mutuoRows.length) {
    const kv = {}; mutuoRows.forEach(r => { if (r.Campo) kv[r.Campo] = r.Valore; });
    if (kv.ImportoIniziale) {
      metti('mutuo', [{
        id: 'mutuo-principale', nome: kv.Nome || 'Mutuo', banca: kv.Banca || '',
        importo_iniziale: round2(parseFloat(String(kv.ImportoIniziale).replace(',', '.')) || 0),
        tasso: parseFloat(String(kv.Tasso).replace(',', '.')) || 0, durata_mesi: parseInt(kv.DurataMesi) || 0,
        rata: round2(parseFloat(String(kv.Rata).replace(',', '.')) || 0), data_inizio: parseDataEU(kv.DataInizio),
        giorno_addebito: parseInt(kv.GiornoAddebito) || 1, quota_utente: parseFloat(kv.QuotaUtente) || 100,
        conto: kv.Conto || '', macro: kv.Macro || 'Casa', cat: kv.Categoria || '', sub: kv.Sottocategoria || 'Rata Mutuo',
        generaRicorrenza: kv.GeneraRicorrenza === '' ? true : b(kv.GeneraRicorrenza), ..._g(kv),
      }]);
    }
  }

  // Finanziamenti
  metti('finanziamenti', leggi('Finanziamenti').map((r, i) => ({
    id: 'fin-imp-' + i, nome: r.Nome,
    importo_iniziale: round2(parseFloat(String(r.ImportoIniziale).replace(',', '.')) || 0),
    tasso: parseFloat(String(r.Tasso).replace(',', '.')) || 0, durata_mesi: parseInt(r.DurataMesi) || 0,
    rata: round2(parseFloat(String(r.Rata).replace(',', '.')) || 0), data_inizio: parseDataEU(r.DataInizio),
    giorno_addebito: parseInt(r.GiornoAddebito) || 1, quota_utente: parseFloat(r.QuotaUtente) || 100,
    conto: r.Conto || '', macro: r.Macro || 'Casa', cat: r.Categoria || '', sub: r.Sottocategoria || '',
    generaRicorrenza: r.GeneraRicorrenza === '' ? true : b(r.GeneraRicorrenza), attivo: r.Attivo === '' ? true : b(r.Attivo), ..._g(r),
  })).filter(f => f.nome));

  // Eventi mutuo
  metti('eventiMutuo', leggi('EventiMutuo').map(r => ({
    id: uid(), tipo: r.Tipo || 'estinzione_parziale',
    importo: round2(parseFloat(String(r.Importo).replace(',', '.')) || 0),
    data: parseDataEU(r.Data), riferimento: r.Riferimento || 'mutuo-principale', ..._g(r),
  })).filter(e => e.importo > 0));

  // Bollette energia (solo se il foglio esiste nel file)
  if (haFoglio('Bollette')) {
    const numO = (v) => { const s = String(v).replace(',', '.'); return s === '' || isNaN(parseFloat(s)) ? null : round2(parseFloat(s)); };
    const intO = (v, vuoto = 0) => { const n = parseInt(v); return isNaN(n) ? vuoto : n; };   // kWh non noti: null, non zero
    metti('bollette', leggi('Bollette').map((r, i) => ({
      id: r.ID || `imp_boll_${i}`, numero: r.Numero || null,
      dal: r.Dal, al: r.Al, giorni: intO(r.Giorni),
      fornitore: r.Fornitore || '', offerta: r.Offerta || null, tariffa: r.Tariffa || 'Bioraria',
      kwhTot: intO(r.ConsumoTot_kWh, null), kwhF1: intO(r.F1_kWh, null), kwhF2: intO(r.F2_kWh, null), kwhF3: intO(r.F3_kWh, null),
      totale: numO(r.Totale), materia: numO(r.MateriaEnergia), trasporto: numO(r.Trasporto),
      oneri: numO(r.Oneri), accise: numO(r.Accise), iva: numO(r.IVA),
      canone: numO(r.CanoneRAI), bonus: numO(r.Bonus), altri: numO(r.AltriImporti),
      completa: String(r.Completa).toLowerCase() !== 'no', note: r.Note || null, origine: 'backup', ..._g(r),
    })).filter(b => b.dal && b.al && b.fornitore));
  }

  // Bisogni/desideri, tetto e obiettivi (solo se il foglio esiste nel file)
  if (haFoglio('Natura')) metti('natura', naturaDaRighe(leggi('Natura')));

  // 730, CU e interventi in detrazione (solo se il foglio esiste nel file)
  if (haFoglio('Fisco')) metti('fisco', fiscoDaRighe(leggi('Fisco')));

  for (const [store, [nome, chiave]] of Object.entries(FOGLI_GREZZI)) {
    metti(store, leggi(nome).map(r => daColonneGrezze(r)).filter(r => r[chiave] !== undefined));
  }
  return { nuovi, preservati };
};

export const importaBackup = async (file) => {
  const wb = XLSX().read(await file.arrayBuffer(), { type: 'array' });
  const { nuovi, preservati } = datiDaFogli((nome) => {
    const ws = wb.Sheets[nome];
    return ws ? XLSX().utils.sheet_to_json(ws, { defval: '' }) : [];
  });
  await dbSostituisci(nuovi);
  await refreshAll();
  // file di prima della 4.0 (senza strumenti): si ricavano dai movimenti, come per il JSON
  if (nuovi.movimenti && nuovi.conti) {
    try { await dopoRipristino(nuovi); } catch (e) { console.error('Allineamento strumenti dopo il ripristino non riuscito:', e); }
  }
  return { movimenti: (nuovi.movimenti || []).length, preservati };
};

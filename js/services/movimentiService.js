// movimentiService.js — CRUD movimenti + aggregazioni per la home e il drill-down.

import { dbAdd, dbDelete, dbBulkPut } from '../core/db.js';
import { state, refreshAll, contoByNome } from '../core/store.js';
import { uid, round2, annomese, annoDi, todayISO } from '../core/utils.js';
import { apprendiDaMovimento, riallineaSuggerimenti } from './suggerimentiService.js';

// --- CRUD ---
export const saveMovimento = async (m) => {
  const obj = {
    id: m.id || uid(),
    data: m.data,
    annomese: annomese(m.data),
    tipo: m.tipo || 'spesa',
    macro: m.macro || '',
    cat: m.cat || '',
    sub: m.sub || '',
    conto: m.conto || '',
    contoDest: m.contoDest || '',
    tag: Array.isArray(m.tag) ? m.tag : [],
    desc: m.desc || '',
    note: m.note || '',
    imp: round2(m.imp),
    origine: m.origine || 'utente',
  };
  // collegamento allo strumento di investimento (solo trasferimenti)
  if (obj.tipo === 'trasferimento' && m.strumentoId) obj.strumentoId = m.strumentoId;
  await dbAdd('movimenti', obj);
  // l'app impara da ogni inserimento (descrizione -> classificazione)
  if (obj.desc && obj.origine === 'utente') await apprendiDaMovimento(obj);
  await refreshAll();
  return obj;
};

export const deleteMovimento = async (id) => {
  await dbDelete('movimenti', id);
  await refreshAll();
};

// Applica una modifica ai movimenti passati che corrispondono a una ricorrenza
// (riconosciuti per descrizione + importo, o sottocategoria + importo per le rate).
// Usato dalla modifica ricorrente con ambito "anche le passate".
export const applicaModificaAmbito = async (ricorrenza, modifiche, ambito) => {
  if (ambito !== 'tutte') return 0;
  const desc = (ricorrenza.desc || ricorrenza.nome || '').toLowerCase();
  const sub = ricorrenza.sub || '';
  const impVecchio = ricorrenza.imp;

  const daAggiornare = state.movimenti.filter(m => {
    const matchDesc = desc && (m.desc || '').toLowerCase() === desc;
    const matchSub = sub && m.sub === sub && Math.abs(m.imp - impVecchio) < 0.02;
    return matchDesc || matchSub;
  }).map(m => { const n = { ...m, ...modifiche }; n.annomese = annomese(n.data); return n; });

  if (daAggiornare.length) {
    await dbBulkPut('movimenti', daAggiornare);
    await refreshAll();
    if (modifiche.macro !== undefined || modifiche.sub !== undefined) await riallineaSuggerimenti();
  }
  return daAggiornare.length;
};

// MODIFICA IN BLOCCO (4.7): patchAmmessa dice se si puo', applicaPatch la fa (pure, testate),
// modificaBulk salva. patch: tipo (+ altroConto per i trasferimenti), macro/cat/sub, conto,
// contoDest, desc, tagAdd, tagRemove, unaTantum.
// macro, cat e sub sono un blocco unico: si riscrivono sempre tutti e tre, vuoti compresi,
// altrimenti la vecchia sottocategoria resta attaccata a una categoria che non ce l'ha.
const _MACRO_INV = 'Investimenti';
export const patchAmmessa = (m, patch) => {
  // categoria e tipo di un investimento vengono dal suo strumento
  if (m.strumentoId && (patch.macro !== undefined || patch.tipo !== undefined)) return false;
  if (patch.conto !== undefined && m.tipo === 'trasferimento') {
    if (m.contoDest === patch.conto) return false;              // da un conto a se stesso
    if (m.strumentoId && contoByNome(m.conto)?.tipo === 'investimenti') return false;   // disinvestimento
  }
  if (patch.tipo === 'trasferimento' && m.tipo !== 'trasferimento' && (!patch.altroConto || patch.altroConto === m.conto)) return false;
  if (patch.unaTantum !== undefined && m.tipo === 'trasferimento') return false;
  return true;
};
export const applicaPatch = (m, patch) => {
  const nuovo = { ...m };
  if (patch.tipo !== undefined && patch.tipo !== m.tipo) {
    nuovo.tipo = patch.tipo;
    if (patch.tipo === 'trasferimento') {      // una spesa esce verso l'altro conto, un'entrata arriva da li'
      if (m.tipo === 'entrata') { nuovo.conto = patch.altroConto; nuovo.contoDest = m.conto; } else nuovo.contoDest = patch.altroConto;
    } else if (m.tipo === 'trasferimento') {
      if (patch.tipo === 'entrata' && m.contoDest) nuovo.conto = m.contoDest;
      nuovo.contoDest = '';
      if (m.macro === _MACRO_INV) { nuovo.macro = ''; nuovo.cat = ''; nuovo.sub = ''; }
    }
  }
  if (patch.macro !== undefined) { nuovo.macro = patch.macro || ''; nuovo.cat = patch.cat || ''; nuovo.sub = patch.sub || ''; }
  if (patch.conto !== undefined) nuovo.conto = patch.conto;
  if (patch.contoDest !== undefined) nuovo.contoDest = patch.contoDest;
  if (patch.desc !== undefined && patch.desc !== '') nuovo.desc = patch.desc;
  if (patch.tagAdd) nuovo.tag = Array.from(new Set([...(m.tag || []), patch.tagAdd]));
  if (patch.tagRemove) {      // senza badare alle maiuscole ('Una tantum' = 'una tantum')
    const via = String(patch.tagRemove).toLowerCase();
    nuovo.tag = (nuovo.tag || []).filter(t => String(t).toLowerCase() !== via);
  }
  if (patch.unaTantum !== undefined) nuovo.tag = conUnaTantum(nuovo.tag, patch.unaTantum);
  return nuovo;
};

// quanti ne ha cambiati: meno di ids.length se per qualcuno la modifica non e' ammessa
export const modificaBulk = async (ids, patch) => {
  const set = new Set(ids);
  const daAggiornare = state.movimenti.filter(m => set.has(m.id) && patchAmmessa(m, patch)).map(m => applicaPatch(m, patch));
  if (!daAggiornare.length) return 0;
  await dbBulkPut('movimenti', daAggiornare);
  await refreshAll();
  // i suggerimenti derivano dai movimenti: cambiata la classificazione, vanno ricostruiti
  if (patch.macro !== undefined) await riallineaSuggerimenti();
  return daAggiornare.length;
};

// Com'e' fatta una selezione: per ogni campo il valore comune, o quanti diversi
export const riepilogoSelezione = (ids) => {
  const set = new Set(ids), movs = state.movimenti.filter(m => set.has(m.id));
  const campo = (f) => { const v = [...new Set(movs.map(f))]; return { valore: v.length === 1 ? v[0] : null, diversi: v.length }; };
  // i livelli di categoria uguali per tutte, dal piu' largo: da li' riparte la scelta
  const comune = {};
  for (const k of ['macro', 'cat', 'sub']) { const v = campo(m => m[k]).valore; if (!v) break; comune[k] = v; }
  const tag = {};
  for (const m of movs) for (const t of new Set(m.tag || [])) if (t && String(t).toLowerCase() !== TAG_UNA_TANTUM) tag[t] = (tag[t] || 0) + 1;
  const segnabili = movs.filter(m => m.tipo !== 'trasferimento');
  return {
    n: movs.length, comune, totali: totaliPeriodo(movs),
    categoria: campo(m => [m.cat || m.macro, m.cat ? m.sub : ''].filter(Boolean).join(' › ')),
    desc: campo(m => m.desc || ''), conto: campo(m => m.conto || ''), tipo: campo(m => m.tipo),
    tag, segnabili: segnabili.length, unaTantum: segnabili.filter(eUnaTantum).length,
  };
};

// Applica un tag in blocco a una lista di movimenti (wrapper di modificaBulk).
// Usato dalla ricerca (selezione multipla) e dalle impostazioni (bulk tag retroattivo).
export const applicaTagBulk = async (ids, tagNome) => {
  if (!tagNome) return 0;
  return modificaBulk(ids, { tagAdd: tagNome });
};

export const togliTagBulk = async (ids, tagNome) => {
  if (!tagNome) return 0;
  return modificaBulk(ids, { tagRemove: tagNome });
};

// --- Filtri di base ---
// Le spese "vere" per la home escludono i trasferimenti (che non sono spese).
export const soloSpese = (movs) => movs.filter(m => m.tipo === 'spesa');
export const soloEntrate = (movs) => movs.filter(m => m.tipo === 'entrata');
export const soloTrasferimenti = (movs) => movs.filter(m => m.tipo === 'trasferimento');

// --- Totali di periodo ---
export const totaliPeriodo = (movs) => {
  let spese = 0, entrate = 0, investito = 0;
  for (const m of movs) {
    if (m.tipo === 'spesa') spese += m.imp;
    else if (m.tipo === 'entrata') entrate += m.imp;
    else if (m.tipo === 'trasferimento') {
      // conta come "investito/accantonato" se la destinazione è un conto risparmio/investimenti
      // (l'indice per nome e' gia' pronto in store: cercare nell'array a ogni riga era
      //  una scansione dentro una scansione, inutile)
      const dest = contoByNome(m.contoDest);
      if (dest && (dest.tipo === 'investimenti' || dest.tipo === 'risparmio')) investito += m.imp;
    }
  }
  return { spese: round2(spese), entrate: round2(entrate), saldo: round2(entrate - spese), investito: round2(investito) };
};

// --- Aggregazione per livello (drill-down) ---
// livello: 'macro' | 'cat' | 'sub'. filtro opzionale { macro, cat }.
// Ritorna righe { chiave, totale, count } ordinate per totale desc.
export const SENZA = { macro: 'Senza gruppo', cat: 'Senza categoria', sub: 'Senza sottocategoria' };
export const aggregaPerLivello = (movs, livello, filtro = {}) => {
  let spese = soloSpese(movs);
  if (filtro.macro) spese = spese.filter(m => m.macro === filtro.macro);
  if (filtro.cat) spese = spese.filter(m => m.cat === filtro.cat);

  const campo = livello === 'macro' ? 'macro' : livello === 'cat' ? 'cat' : 'sub';
  const agg = {};
  for (const m of spese) {
    const k = m[campo] || SENZA[campo];
    agg[k] = agg[k] || { chiave: k, totale: 0, count: 0 };
    agg[k].totale += m.imp;
    agg[k].count++;
  }
  const righe = Object.values(agg).map(r => ({ ...r, totale: round2(r.totale) }));
  righe.sort((a, b) => b.totale - a.totale);
  const tot = righe.reduce((s, r) => s + r.totale, 0);
  righe.forEach(r => r.pct = tot > 0 ? (r.totale / tot * 100) : 0);
  return righe;
};

// Movimenti di una specifica voce (per l'accesso diretto via icona)
export const movimentiDiVoce = (movs, filtro = {}) => {
  let out = movs;
  if (filtro.tipo) out = out.filter(m => m.tipo === filtro.tipo);
  if (filtro.macro) out = out.filter(m => m.macro === filtro.macro);
  if (filtro.cat) out = out.filter(m => m.cat === filtro.cat);
  if (filtro.sub) out = out.filter(m => m.sub === filtro.sub);
  return out.sort((a, b) => b.data.localeCompare(a.data));
};

// --- Riferimento mensile di spesa (per i delta "vs solito") ---
//
// Due scelte, imparate guardando i dati veri.
//
// FINESTRA MOBILE, non tutto l'archivio. Prima si faceva la media di ogni mese dal
// primo movimento a oggi: dopo dieci anni il metro era una persona con un'altra vita
// e un altro stipendio. Adesso contano gli ultimi 12 mesi CHIUSI: il mese in corso
// resta fuori, perche' a meta' mese e' sempre "sotto la media" e non vuol dire niente.
//
// LE UNA TANTUM NON FANNO IL MESE TIPICO. Un movimento col tag 'una tantum' (lo stesso
// del Bilancio) e' uscito davvero e resta nei totali, ma il "solito" deve descrivere
// come vivi, non il mese in cui hai saldato l'auto. Unica fonte della regola: eUnaTantum.
export const TAG_UNA_TANTUM = 'una tantum';
export const eUnaTantum = (m) => (m.tag || []).some(t => String(t).toLowerCase() === TAG_UNA_TANTUM);
// L'interruttore "Una tantum" del movimento (3.60): accende o spegne il tag, senza
// toccare gli altri e senza badare a come era scritto ('Una Tantum').
export const conUnaTantum = (tag = [], acceso) => {
  const altri = tag.filter(t => String(t).toLowerCase() !== TAG_UNA_TANTUM);
  return acceso ? [...altri, TAG_UNA_TANTUM] : altri;
};

// MEDIANA, non media. Una spesa una tantum grossa avvelena la media per un anno
// intero: dopo l'acquisto di un'auto la media a 12 mesi sale di oltre il 50% mentre
// la mediana resta ferma — per dodici mesi l'app dichiarerebbe ogni mese "molto sotto
// la media", che e' esattamente il momento in cui NON vuoi essere rassicurato.
// E' il mese tipico, non il mese medio.
const FINESTRA_MESI = 12;

export const baselineSpeseMensile = (meseCorrente) => {
  const perMese = {};
  for (const m of state.movimenti) {
    if (m.tipo !== 'spesa') continue;
    if (m.annomese >= meseCorrente) continue;       // solo mesi gia' chiusi
    perMese[m.annomese] = (perMese[m.annomese] || 0) + (eUnaTantum(m) ? 0 : m.imp);
  }
  const valori = Object.keys(perMese).sort().slice(-FINESTRA_MESI).map(k => perMese[k]);
  if (!valori.length) return 0;
  valori.sort((a, b) => a - b);
  const n = valori.length;
  const mediana = n % 2 ? valori[(n - 1) / 2] : (valori[n / 2 - 1] + valori[n / 2]) / 2;
  return round2(mediana);
};

// vecchio nome, mantenuto per non rompere eventuali import esterni
export const mediaSpeseMensile = baselineSpeseMensile;

// --- Confronto con l'anno prima A PARITA' DI CALENDARIO (3.71) ---
// Unica regola per Analisi (Anno e Categoria) e per i panieri. L'anno in corso si
// confronta con lo STESSO TRATTO dell'anno prima (1 gennaio - stesso giorno): a marzo
// tre mesi contro dodici davano un -75% che era solo il calendario. Un anno con i dati
// partiti dopo gennaio (il primo) e' "incompleto": niente percentuale, non vuol dire nulla.
export const primaDataMovimenti = () => state.movimenti.reduce((m, x) => (x.data < m ? x.data : m), '9999');

// 'AAAA-MM' del primo movimento se `anno` e' il primo anno e parte dopo gennaio, altrimenti null
export const annoIncompleto = (anno, primaData = primaDataMovimenti()) =>
  (String(anno) === primaData.slice(0, 4) && primaData.slice(5) > '01-31' ? primaData.slice(0, 7) : null);

// somma degli importi dei movimenti che passano `filtro` nell'anno, fino al giorno 'MM-GG' incluso
export const sommaAnno = (filtro, anno, finoMMGG = null) => round2(state.movimenti.reduce((s, m) => {
  if (m.data.slice(0, 4) !== String(anno) || !filtro(m)) return s;
  return finoMMGG && m.data.slice(5) > finoMMGG ? s : s + m.imp;
}, 0));

export const confrontoAnnoPrima = (filtro, anno, oggi = todayISO()) => {
  const a = String(anno), prima = String(Number(a) - 1);
  const parziale = a === oggi.slice(0, 4);
  const finoA = parziale ? oggi.slice(5) : null;
  const cur = sommaAnno(filtro, a, finoA), prec = sommaAnno(filtro, prima, finoA);
  const pd = primaDataMovimenti();
  const valido = prec > 0 && !annoIncompleto(prima, pd) && !annoIncompleto(a, pd) && prima >= pd.slice(0, 4);
  return { anno: a, prima, cur, prec, parziale, finoA, pct: valido && !(parziale && !cur) ? Math.round((cur - prec) / prec * 100) : null };
};

// --- Spese per anno (vista Anno) ---
// Anni FUTURI (movimenti gia' datati: una prenotazione, una rata futura) non sono
// anni da analizzare: Analisi e Bilancio si fermano all'anno in corso (3.74).
export const eAnnoFuturo = (anno, oggi = todayISO()) => String(anno) > oggi.slice(0, 4);

// Un movimento datato dopo oggi (una bolletta gia' nota) sta nei saldi, ma le analisi per
// anno dicono "al 3 gen": contano fino a oggi, come il confronto con l'anno prima (4.0).
export const eDopoOggi = (m, oggi = todayISO()) => m.data > oggi;

export const spesePerAnno = (oggi = todayISO()) => {
  const perAnno = {};
  for (const m of state.movimenti) {
    if (m.tipo !== 'spesa') continue;
    const a = annoDi(m.data);
    if (eDopoOggi(m, oggi)) continue;
    perAnno[a] = (perAnno[a] || 0) + m.imp;
  }
  return Object.entries(perAnno)
    .map(([anno, tot]) => ({ anno, totale: round2(tot) }))
    .sort((a, b) => a.anno.localeCompare(b.anno));
};

// --- Investito per mese (vista investimenti nel tempo) ---
export const investitoPerMese = () => {
  const perMese = {};
  for (const m of state.movimenti) {
    if (m.tipo !== 'trasferimento') continue;
    const dest = contoByNome(m.contoDest);
    const isInv = dest ? (dest.tipo === 'investimenti') : (m.macro === 'Investimenti');
    if (!isInv) continue;
    perMese[m.annomese] = (perMese[m.annomese] || 0) + m.imp;
  }
  return Object.entries(perMese)
    .map(([mese, tot]) => ({ mese, totale: round2(tot) }))
    .sort((a, b) => a.mese.localeCompare(b.mese));
};

// --- Ricerca full-text con totale aggregato ---
// Ricerca potenziata: testo libero + FILTRI (tipo, macro, conto, intervallo date,
// intervallo importi). Ritorna totali SEPARATI per tipo, così la somma è sempre
// leggibile anche con risultati misti (spese+entrate insieme confondevano).
// Il confronto testuale IGNORA GLI ACCENTI: "caffe" trova "Caffè".
const _norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const cercaMovimenti = (query, filtri = {}) => {
  const q = _norm((query || '').trim());
  const haFiltri = filtri.tipo || filtri.macro || filtri.cat || filtri.sub || filtri.conto || filtri.tag || filtri.da || filtri.a || filtri.min != null || filtri.max != null;
  if (!q && !haFiltri) return { risultati: [], totali: { spese: 0, entrate: 0, trasf: 0 }, count: 0 };

  // Termini di ricerca: separati da virgola = logica OR (trova chi contiene ANCHE SOLO uno).
  // "hotel, volo, marocco" -> match se il movimento contiene hotel OPPURE volo OPPURE marocco.
  // Senza virgole si comporta come prima: un unico termine.
  const termini = q ? q.split(',').map(t => t.trim()).filter(Boolean) : [];

  // Un termine matcha un movimento se compare nella DESCRIZIONE all'INIZIO di una
  // parola. Solo descrizione: per categoria/conto/periodo ci sono i Filtri, e cercare
  // ovunque falsava i risultati (cercando "spesa" arrivava tutta la macro Spese).
  // Inizio parola: "volo" trova "Volo Ryanair" ma NON "tavolo"; "dm" trova "DM"
  // ma non le parole che lo contengono in mezzo. Funziona anche con termini di più
  // parole ("spesa co" trova "Spesa Conad").
  // Un termine interamente numerico matcha anche l'importo esatto.
  const terminMatch = (m, t) => {
    if (m.desc) {
      const d = _norm(m.desc);
      let i = d.indexOf(t);
      while (i !== -1) {
        if (i === 0 || !/[a-z0-9]/.test(d[i - 1])) return true;   // confine di parola prima
        i = d.indexOf(t, i + 1);
      }
    }
    const num = parseFloat(t.replace(',', '.'));
    if (!isNaN(num) && /^[\d.,]+$/.test(t) && Math.abs(m.imp - num) < 0.005) return true;
    return false;
  };

  const risultati = state.movimenti.filter(m => {
    // filtri strutturati (tutti in AND)
    if (filtri.tipo && m.tipo !== filtri.tipo) return false;
    if (filtri.macro && m.macro !== filtri.macro) return false;
    if (filtri.cat && m.cat !== filtri.cat) return false;
    // sub: '__vuota__' = solo movimenti SENZA sottocategoria; altrimenti match esatto
    if (filtri.sub === '__vuota__') { if (m.sub) return false; }
    else if (filtri.sub && m.sub !== filtri.sub) return false;
    // un trasferimento e' di tutti e due i conti: quello da cui parte e quello in cui arriva
    if (filtri.conto && m.conto !== filtri.conto && m.contoDest !== filtri.conto) return false;
    if (filtri.tag && !(m.tag || []).includes(filtri.tag)) return false;
    if (filtri.da && m.data < filtri.da) return false;
    if (filtri.a && m.data > filtri.a) return false;
    if (filtri.min != null && m.imp < filtri.min) return false;
    if (filtri.max != null && m.imp > filtri.max) return false;
    // testo libero: basta che UNO dei termini matchi (OR)
    if (!termini.length) return true;
    return termini.some(t => terminMatch(m, t));
  }).sort((a, b) => b.data.localeCompare(a.data));

  const totali = {
    spese: round2(risultati.filter(m => m.tipo === 'spesa').reduce((s, m) => s + m.imp, 0)),
    entrate: round2(risultati.filter(m => m.tipo === 'entrata').reduce((s, m) => s + m.imp, 0)),
    trasf: round2(risultati.filter(m => m.tipo === 'trasferimento').reduce((s, m) => s + m.imp, 0)),
  };
  return { risultati, totali, count: risultati.length };
};

// --- Tipo prevalente di una macro ---
// "Entrate" si guarda con le entrate, "Investimenti" con i trasferimenti, il resto con le
// spese. Unica regola per Analisi (lista delle categorie e vista nel tempo).
const _contaTipi = (movs) => {
  const conta = {};
  for (const m of movs) {
    const c = conta[m.macro] || (conta[m.macro] = {});
    c[m.tipo] = (c[m.tipo] || 0) + 1;
  }
  return conta;
};
const _prevalente = (c) => Object.entries(c || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || 'spesa';
export const tipoPrevalenteMacro = (macro, movs = state.movimenti) =>
  _prevalente(_contaTipi(movs.filter(m => m.macro === macro))[macro]);

// Seconda riga di un movimento nelle liste: categoria › sottocategoria (la macro
// la dice gia' l'icona) e il conto solo se non e' quello principale. I trasferimenti mostrano
// da dove a dove.
export const partiSottotitolo = (m, principale = '') => {
  if (m.tipo === 'trasferimento') {
    const tratta = [m.conto, m.contoDest].filter(Boolean).join(' → ');
    return { testo: tratta || 'trasferimento', conto: '' };
  }
  const testo = [m.cat, m.sub].filter(Boolean).join(' › ') || m.macro || m.tipo;
  return { testo, conto: m.conto && m.conto !== principale ? m.conto : '' };
};
export const sottotitoloMovimento = (m, principale = '') => {
  const p = partiSottotitolo(m, principale);
  return p.conto ? `${p.testo} · ${p.conto}` : p.testo;
};

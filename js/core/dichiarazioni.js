// dichiarazioni.js — I MODELLI 730, anno d'imposta per anno d'imposta.
//
// Il 730 chiude il cerchio che la busta paga lascia aperto: detrazioni vere, reddito
// complessivo e saldo. GERARCHIA DELLE FONTI: 730 > conguaglio di busta > CU.
//
// Dalla 3.65 i dati NON stanno piu' nel codice: vivono nello store 'fisco' (vedi
// fiscoDati.js), entrano nel backup e si leggono da state.fisco. Qui restano le regole
// pubbliche (scaglioni, plafond) e i calcoli sui dati dell'utente.

import { state } from './store.js';

// Le dichiarazioni presenti, in ordine di anno crescente.
export const dichiarazioni = () => state.fisco.dichiarazioni;

// ─────────────────────────────────────────────────────────────────────────────
// SCAGLIONI IRPEF STORICI. Non sono due set, sono TRE, e usarne uno per l'altro
// falsa il confronto anche di centinaia di euro su un anno solo.
//   2016-2021: 23% / 27% / 38% / 41% / 43%
//   2022-2023: 23% / 25% / 35% / 43%      (riforma 2022, quattro scaglioni)
//   dal 2024:  23% / 35% / 43%            (accorpamento dei primi due)
// ─────────────────────────────────────────────────────────────────────────────
export const scaglioniDi = (anno) => {
  if (anno <= 2021) return [[15000, 0.23], [28000, 0.27], [55000, 0.38], [75000, 0.41], [Infinity, 0.43]];
  if (anno <= 2023) return [[15000, 0.23], [28000, 0.25], [50000, 0.35], [Infinity, 0.43]];
  return [[28000, 0.23], [50000, 0.35], [Infinity, 0.43]];
};

export const irpefPerScaglioni = (imponibile, anno) => {
  let dovuta = 0, prec = 0;
  for (const [limite, aliquota] of scaglioniDi(anno)) {
    if (imponibile <= prec) break;
    dovuta += (Math.min(imponibile, limite) - prec) * aliquota;
    prec = limite;
  }
  return Math.round(dovuta * 100) / 100;
};

export const dichiarazioneDi = (anno) => dichiarazioni().find(d => d.anno === Number(anno)) || null;
export const anniDichiarati = () => dichiarazioni().map(d => d.anno).sort((a, b) => b - a);
// L'anno in cui il credito di una dichiarazione entra materialmente in banca.
export const dichiarazioneIncassataNel = (anno) =>
  dichiarazioni().find(d => d.presentata === Number(anno)) || null;

// ─────────────────────────────────────────────────────────────────────────────
// PREVIDENZA COMPLEMENTARE — il plafond di deduzione.
//
// Tetto ordinario: 5.164,57 EUR l'anno, e ci rientrano i contributi del lavoratore
// E quelli del datore. Il TFR conferito NO: non e' deducibile, non erode il plafond.
//
// Prima occupazione (art. 8 c.6 D.lgs 252/2005): chi ha iniziato a lavorare dopo il
// 1/1/2007 e nei primi cinque anni di adesione non ha saturato il tetto, dal SESTO al
// VENTICINQUESIMO anno puo' alzarlo di quanto ha lasciato sul tavolo, fino a
// +2.582,29 EUR l'anno. Il plafond arretrato non si perde: scade col 25o anno.
// ─────────────────────────────────────────────────────────────────────────────
// Il tetto ordinario NON e' una costante: fermo a 5.164,57 dal 2007, la legge di
// bilancio 2026 lo ha portato a 5.300 dal periodo d'imposta 2026. Tenerlo come numero
// fisso avrebbe falsato ogni percentuale dal 2026 in poi, quindi e' una tabella per anno.
const PLAFOND_PER_ANNO = [
  { dal: 2026, valore: 5300.00 },
  { dal: 2007, valore: 5164.57 },
];
export const plafondOrdinarioDi = (anno) =>
  (PLAFOND_PER_ANNO.find(x => Number(anno) >= x.dal) || PLAFOND_PER_ANNO[PLAFOND_PER_ANNO.length - 1]).valore;

// L'incremento massimo da prima occupazione invece non e' stato ritoccato: resta
// 2.582,29. Quindi dal 2026 il tetto massimo raggiungibile e' 7.882,29, non 7.746,86.
export const PLAFOND_INCREMENTO_MAX = 2582.29;

// ANNO DI ADESIONE al fondo: RICAVATO dai dati (dalla 3.66 non sta nel codice). E' il
// primo anno con contributi al fondo in busta; senza buste, il primo 730 con contributi
// dedotti; senza nessuno dei due, il primo 730 (o l'anno in corso).
// Primi cinque anni = adesione .. adesione+4; finestra dell'incremento fino al 25o anno.
export const annoAdesione = () => {
  const daBuste = state.stipendi
    .filter(b => (b.cometa_dipendente || 0) + (b.cometa_azienda || 0) + (b.tfr_a_fondo_pensione || 0) > 0)
    .map(b => Number(b.anno)).filter(Boolean);
  if (daBuste.length) return Math.min(...daBuste);
  const dich = dichiarazioni();
  const conFondo = dich.filter(d => dedottoDi(d) > 0).map(d => d.anno);
  if (conFondo.length) return Math.min(...conFondo);
  return dich.length ? dich[0].anno : new Date().getFullYear();
};
const primiCinque = () => { const a = annoAdesione(); return [a, a + 1, a + 2, a + 3, a + 4]; };

export const dedottoDi = (d) => (d.cometaOrdinario || 0) + (d.cometaPrimaOccupazione || 0);

export const plafondPrimaOccupazione = (anno) => {
  const PRIMI_CINQUE = primiCinque();
  const adesione = PRIMI_CINQUE[0], fineCinque = PRIMI_CINQUE[4];
  const PLAFOND_PRIMI_5 = PRIMI_CINQUE.reduce((s, a) => s + plafondOrdinarioDi(a), 0);
  const nei5 = dichiarazioni().filter(d => PRIMI_CINQUE.includes(d.anno));
  const dedotto5 = nei5.reduce((s, d) => s + dedottoDi(d), 0);
  const usatoDopo = dichiarazioni().filter(d => d.anno > fineCinque)
    .reduce((s, d) => s + (d.cometaPrimaOccupazione || 0), 0);
  const residuo = Math.round((PLAFOND_PRIMI_5 - dedotto5 - usatoDopo) * 100) / 100;
  const incremento = Math.min(PLAFOND_INCREMENTO_MAX, Math.max(0, residuo));
  const annoRif = anno || new Date().getFullYear();
  const ordinario = plafondOrdinarioDi(annoRif);
  return {
    anno: Number(annoRif),
    primiCinqueAnni: PRIMI_CINQUE, dedottoNeiPrimiCinque: Math.round(dedotto5 * 100) / 100,
    usatoNellaFinestra: Math.round(usatoDopo * 100) / 100,
    residuo: Math.max(0, residuo),
    incrementoAnnuo: incremento,
    ordinario,
    tettoAnnuo: Math.round((ordinario + incremento) * 100) / 100,
    scadenza: adesione + 24,   // 25o anno di adesione
  };
};

// Serie anno per anno: quanto hai dedotto e quanto ti e' avanzato del tetto ordinario.
export const seriePlafond = () => dichiarazioni().map(d => {
  const ded = dedottoDi(d);
  const tetto = plafondOrdinarioDi(d.anno);
  return {
    anno: d.anno, dedotto: Math.round(ded * 100) / 100,
    ordinario: d.cometaOrdinario || 0, primaOccupazione: d.cometaPrimaOccupazione || 0,
    tetto,
    nonUsato: Math.round((tetto - ded) * 100) / 100,
    quota: Math.round(ded / tetto * 100),
  };
});

// Riga dell'anno per la barra: se per quell'anno non c'e' una dichiarazione (tipicamente
// l'anno in corso, il cui 730 si presenta l'anno prossimo) restituisce comunque il tetto,
// con dedotto a zero e la nota che il dato non c'e' ancora.
export const plafondAnno = (anno) => {
  const a = Number(anno);
  const riga = seriePlafond().find(r => r.anno === a);
  const p = plafondPrimaOccupazione(a);
  if (riga) return { ...riga, dichiarato: true, tettoConRecupero: p.tettoAnnuo, incremento: p.incrementoAnnuo };
  const tetto = plafondOrdinarioDi(a);
  return {
    anno: a, dedotto: 0, ordinario: 0, primaOccupazione: 0, tetto,
    nonUsato: tetto, quota: 0, dichiarato: false,
    tettoConRecupero: p.tettoAnnuo, incremento: p.incrementoAnnuo,
  };
};

// Gli anni su cui la barra puo' navigare: quelli dichiarati piu' l'anno in corso.
export const anniPlafond = () => {
  const anni = new Set(dichiarazioni().map(d => d.anno));
  anni.add(new Date().getFullYear());
  return [...anni].sort((a, b) => b - a);
};

// ─────────────────────────────────────────────────────────────────────────────
// VERIFICA DELLE IDENTITA' CONTABILI. Non e' un vezzo: se domani si aggiunge un anno
// a mano e si sbaglia una casella, questo lo becca prima che finisca in una schermata.
// ─────────────────────────────────────────────────────────────────────────────
export const verificaIdentita = () => dichiarazioni().map(d => {
  const netta = d.impostaLorda - d.detr.totale;
  const diff = d.impostaNetta - d.ritenute;
  const teorica = irpefPerScaglioni(d.imponibile, d.anno);
  return {
    anno: d.anno,
    scartoNetta: Math.round((netta - d.impostaNetta) * 100) / 100,
    scartoDifferenza: Math.round((diff - d.differenza) * 100) / 100,
    scartoScaglioni: Math.round((teorica - d.impostaLorda) * 100) / 100,
  };
});

// ─────────────────────────────────────────────────────────────────────────────
// DETRAZIONI PLURIENNALI — i bonus edilizi in corso (quadro E sezione III-A del 730):
// dieci rate annuali uguali al 50% della spesa, la prima nell'anno della spesa.
// ─────────────────────────────────────────────────────────────────────────────
export const interventiPluriennali = () => state.fisco.interventi;

const rataDi = (i) => i.rataAnnua != null ? i.rataAnnua : Math.round(i.spesa * 0.5 / i.rate * 100) / 100;

// Quanto vale la detrazione pluriennale in un dato anno d'imposta.
//
// Per gli anni GIA' DICHIARATI vince il 730: e' il dato vero. La ricostruzione dalle
// rate serve solo a proiettare il futuro, e non puo' sostituire il passato perche' un
// intervento puo' essere stato portato in detrazione con un anno di ritardo (una spesa
// che nel 730 dell'anno dopo non c'era ancora e compare solo nei modelli successivi).
export const detrazionePluriennaleCalcolata = (anno) => Math.round(interventiPluriennali()
  .filter(i => anno >= i.annoSpesa && anno < i.annoSpesa + i.rate)
  .reduce((s, i) => s + rataDi(i), 0) * 100) / 100;

export const detrazionePluriennale = (anno) => {
  const d = dichiarazioni().find(x => x.anno === Number(anno));
  if (d) return Math.round((d.detr.recupero + d.detr.arredo) * 100) / 100;
  return detrazionePluriennaleCalcolata(anno);
};

// Il calendario di quello che resta: dal primo anno non ancora dichiarato in poi.
// Serve per sapere quando lo sconto finisce — e di quanto sale l'imposta quel giorno.
export const creditiInMaturazione = (daAnno) => {
  const ultimo = Math.max(...interventiPluriennali().map(i => i.annoSpesa + i.rate - 1));
  const righe = [];
  for (let a = daAnno; a <= ultimo; a++) {
    const voci = interventiPluriennali()
      .filter(i => a >= i.annoSpesa && a < i.annoSpesa + i.rate)
      .map(i => ({ tipo: i.tipo, annoSpesa: i.annoSpesa, rata: a - i.annoSpesa + 1, su: i.rate, importo: rataDi(i) }));
    righe.push({ anno: a, voci, tot: Math.round(voci.reduce((s, v) => s + v.importo, 0) * 100) / 100 });
  }
  return { righe, residuoTotale: Math.round(righe.reduce((s, r) => s + r.tot, 0) * 100) / 100, ultimoAnno: ultimo };
};

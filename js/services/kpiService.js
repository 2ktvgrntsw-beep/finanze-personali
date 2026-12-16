// kpiService.js — L'ANDAMENTO: quattro indicatori, sempre sull'ANNO.
//
// Decisioni prese con l'utente (dicembre 2026):
//  · l'unità è l'anno solare. L'anno in corso va da gennaio a oggi e si confronta con
//    LO STESSO TRATTO dell'anno prima (1/1–16/12/2026 contro 1/1–16/12/2025), non
//    con l'anno intero: a metà anno sembrerebbe sempre tutto più basso.
//  · niente risparmio marginale (Δ risparmio / Δ entrate): con entrate che variano
//    del 5% una vacanza ribalta il numero. Scartato.
//  · i numeri vengono dai service esistenti: qui si combinano, non si ricalcolano.
//
// I quattro indicatori:
//  1. RISPARMIO LIBERO = (entrate − spese − capitale del mutuo) / entrate, tutto senza
//     una tantum (bilancioTra). Il capitale è risparmio, ma forzato e illiquido: qui
//     conta quello che resta davvero a disposizione. Cometa non passa dal conto e
//     resta fuori da sé. Obiettivo ≥ 20%.
//  2. DESIDERI sulle entrate, contro il tetto impostato in Bisogni e desideri
//     (quotaDesideriSuEntrate: la stessa misura di quella pagina).
//  3. MESI DI EMERGENZA = (liquidità + Salvadanaio + investimenti, ESCLUSO il fondo
//     pensione) / spesa del mese tipico (mediana degli ultimi 12 mesi chiusi, rata del
//     mutuo intera: in un'emergenza la paghi lo stesso). Obiettivo 6 mesi.
//  4. INVESTITO IN ANNI DI SPESA = versato negli investimenti (escluso il fondo) /
//     (12 × mese tipico). È il VERSATO, non il valore di mercato: l'app non lo conosce.
//
// 3 e 4 sono "fotografie" a una data: per l'anno in corso oggi; per gli anni passati il
// 31/12; il confronto è la fine dello stesso mese dell'anno prima. Prima di oggi la
// liquidità non è un dato registrato ma una stima ricostruita all'indietro dai movimenti
// (serieStoricoPatrimonio): per questo il dettaglio la segna come stima.

import { state } from '../core/store.js';
import { round2, todayISO } from '../core/utils.js';
import { bilancioTra, quotaDesideriSuEntrate } from './bilancioService.js';
import { tettoDesideri } from './naturaService.js';
import { baselineSpeseMensile, eUnaTantum } from './movimentiService.js';
import { patrimonioLiquido, serieStoricoPatrimonio, totalePassivita } from './patrimonioService.js';
import { ESCLUDI_PREVIDENZA, eContoFondo } from './fondoPensioneService.js';
import { versato } from './strumentiService.js';

export const OBIETTIVO_RISPARMIO = 20;   // % delle entrate
export const OBIETTIVO_EMERGENZA = 6;    // mesi
// Fascia "quasi": entro l'80% dell'obiettivo (se più alto è meglio) o fino al 10%
// sopra il tetto (se più basso è meglio).
const QUASI_ALTO = 0.8, QUASI_BASSO = 1.1;

export const VOCI = [
  { voce: 'risparmio', etichetta: 'Risparmio libero', verso: 'alto', unita: '%' },
  { voce: 'desideri', etichetta: 'Desideri sulle entrate', verso: 'basso', unita: '%' },
  { voce: 'emergenza', etichetta: 'Mesi di emergenza', verso: 'alto', unita: 'mesi' },
  { voce: 'investito', etichetta: 'Investito in anni di spesa', verso: 'alto', unita: 'anni' },
];
export const vocePer = (voce) => VOCI.find(v => v.voce === voce) || null;

// ─── periodi ────────────────────────────────────────────────────────────────
const bisestile = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;

// Lo stesso giorno in un altro anno (il 29 febbraio diventa il 28).
export const stessoGiorno = (data, anno) => {
  const md = data.slice(5);
  return `${anno}-${md === '02-29' && !bisestile(Number(anno)) ? '02-28' : md}`;
};

// Il tratto di un anno da guardare: l'anno corrente fino a oggi, gli altri interi.
export const periodoAnno = (anno, oggi = todayISO()) => {
  const a = String(anno);
  const corrente = a === oggi.slice(0, 4);
  return { anno: a, da: `${a}-01-01`, a: corrente ? oggi : `${a}-12-31`, parziale: corrente };
};

// Lo stesso tratto dell'anno prima: per l'anno corrente si ferma allo stesso giorno.
export const periodoConfronto = (anno, oggi = todayISO()) => {
  const p = periodoAnno(anno, oggi);
  const prec = String(Number(p.anno) - 1);
  return { anno: prec, da: `${prec}-01-01`, a: p.parziale ? stessoGiorno(oggi, prec) : `${prec}-12-31`, parziale: p.parziale };
};

const meseDopo = (am) => {
  const [a, m] = am.split('-').map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
};

// ─── le "fotografie" a fine mese ────────────────────────────────────────────
const _ESCLUSI = ['asset', ESCLUDI_PREVIDENZA];

// Liquidità + Salvadanaio + investimenti (senza fondo pensione) alla fine del mese am.
// Il mese in corso è il valore di oggi; i mesi passati vengono dalla serie storica,
// che toglie i debiti (non il mutuo): qui si rimettono, perché conta quanto HAI.
export const disponibileA = (am, oggi = todayISO()) => {
  if (am >= oggi.slice(0, 7)) return { valore: round2(patrimonioLiquido()), stima: false };
  // un mese senza movimenti non ha un punto suo: vale quello dell'ultimo mese prima
  const punto = serieStoricoPatrimonio(_ESCLUSI).punti.filter(p => p.annomese <= am).pop();
  if (!punto) return { valore: null, stima: true };
  return { valore: round2(punto.valore + totalePassivita(_ESCLUSI)), stima: true };
};

// Mese tipico visto alla fine di am: la mediana dei 12 mesi chiusi fino ad am compreso.
// Per il mese in corso, quelli chiusi prima (come nella pagina Spese).
export const spesaTipicaA = (am, oggi = todayISO()) =>
  baselineSpeseMensile(am >= oggi.slice(0, 7) ? oggi.slice(0, 7) : meseDopo(am));

// Versato negli investimenti a una data: strumenti dei conti investimento attivi,
// escluso il fondo pensione (fonte unica: versato() di strumentiService).
export const versatoInvestitoA = (data) => round2(state.strumenti.reduce((t, s) => {
  const c = state.conti.find(x => x.id === s.contoId);
  if (!c || c.tipo !== 'investimenti' || c.attivo === false || eContoFondo(c)) return t;
  return t + versato(s, data);
}, 0));

// ─── i quattro indicatori su un periodo ─────────────────────────────────────
const _risparmio = (p) => {
  const b = bilancioTra(p.da, p.a);
  return {
    valore: b.tassoLibero, entrate: b.entrateOrdinarie, libero: b.liberoOrdinario,
    capitale: b.capitaleDebito, conCapitale: b.tassoOrdinario,
  };
};

const _desideri = (p) => {
  const q = quotaDesideriSuEntrate(p.da, p.a);
  return { valore: q.pct == null ? null : round2(q.pct), desideri: q.desideri, entrate: q.entrate };
};

// Data della fotografia: oggi per l'anno corrente, il 31/12 per gli altri; per il
// confronto, la fine dello stesso mese dell'anno prima.
const _meseFoto = (p, oggi) => (p.parziale && p.anno === oggi.slice(0, 4) ? oggi.slice(0, 7) : p.a.slice(0, 7));
const _dataFoto = (am, oggi) => (am >= oggi.slice(0, 7) ? oggi : `${am}-31`);

const _emergenza = (am, oggi) => {
  const d = disponibileA(am, oggi), tipica = spesaTipicaA(am, oggi);
  // Una stima negativa vuol dire che, così indietro, ai movimenti manca qualcosa
  // (succede nel 2016): meglio "non disponibile" che un numero falso.
  const attendibile = d.valore != null && !(d.stima && d.valore < 0);
  return {
    valore: attendibile && tipica > 0 ? round2(d.valore / tipica) : null,
    disponibile: d.valore, tipica, stima: d.stima, mese: am,
  };
};

const _investito = (am, oggi) => {
  const v = versatoInvestitoA(_dataFoto(am, oggi)), tipica = spesaTipicaA(am, oggi);
  return { valore: tipica > 0 ? round2(v / (12 * tipica)) : null, versato: v, spesaAnnua: round2(12 * tipica), mese: am };
};

const _calcola = (voce, p, oggi) => {
  if (voce === 'risparmio') return _risparmio(p);
  if (voce === 'desideri') return _desideri(p);
  const am = _meseFoto(p, oggi);
  return voce === 'emergenza' ? _emergenza(am, oggi) : _investito(am, oggi);
};

export const obiettivoDi = (voce) => (voce === 'risparmio' ? OBIETTIVO_RISPARMIO
  : voce === 'emergenza' ? OBIETTIVO_EMERGENZA
  : voce === 'desideri' ? tettoDesideri() : null);

// Stato rispetto all'obiettivo: 'ok' | 'quasi' | 'no' | null (nessun obiettivo).
export const statoKpi = (valore, obiettivo, verso) => {
  if (valore == null || obiettivo == null) return null;
  if (verso === 'basso') return valore <= obiettivo ? 'ok' : valore <= obiettivo * QUASI_BASSO ? 'quasi' : 'no';
  return valore >= obiettivo ? 'ok' : valore >= obiettivo * QUASI_ALTO ? 'quasi' : 'no';
};

// Tendenza rispetto al confronto: 'meglio' | 'peggio' | 'uguale' | null.
export const tendenza = (valore, prec, verso, unita) => {
  if (valore == null || prec == null) return null;
  const soglia = unita === '%' ? 0.5 : 0.05;   // sotto, è rumore di arrotondamento
  const d = valore - prec;
  if (Math.abs(d) < soglia) return 'uguale';
  return (d > 0) === (verso === 'alto') ? 'meglio' : 'peggio';
};

// Una voce in un anno, col confronto allo stesso tratto dell'anno prima.
export const kpiAnno = (voce, anno, oggi = todayISO()) => {
  const def = vocePer(voce);
  const p = periodoAnno(anno, oggi), c = periodoConfronto(anno, oggi);
  const ora = _calcola(voce, p, oggi);
  const prima = _calcola(voce, c, oggi);
  const obiettivo = obiettivoDi(voce);
  return {
    ...def, anno: p.anno, periodo: p, confronto: c, ...ora,
    prec: prima.valore, datiPrec: prima, obiettivo,
    stato: statoKpi(ora.valore, obiettivo, def.verso),
    tendenza: tendenza(ora.valore, prima.valore, def.verso, def.unita),
  };
};

// La card: le quattro voci dell'anno in corso.
export const andamentoAnno = (oggi = todayISO()) => ({
  anno: oggi.slice(0, 4), al: oggi,
  voci: VOCI.map(v => kpiAnno(v.voce, oggi.slice(0, 4), oggi)),
});

// Il dettaglio: la voce anno per anno, dal primo anno con movimenti, dal più recente.
export const storicoKpi = (voce, oggi = todayISO()) => {
  if (!vocePer(voce) || !state.movimenti.length) return [];
  const primaData = state.movimenti.reduce((m, x) => (x.data < m ? x.data : m), '9999');
  const primo = Number(primaData.slice(0, 4));
  const ultimo = Number(oggi.slice(0, 4));
  const out = [];
  for (let a = ultimo; a >= primo; a--) {
    // il primo anno, se i dati non partono da gennaio, è un anno a metà
    const incompleto = a === primo && primaData.slice(5) > '01-31' ? primaData.slice(0, 7) : null;
    out.push({ ...kpiAnno(voce, a, oggi), incompleto });
  }
  return out;
};

// ─── UNA TANTUM DI UN ANNO (3.60): pagina #/una-tantum ───────────────────────
// Le segnate (restano nei totali, escono dal risparmio libero e dai desideri) e
// quanto pesano: il risparmio libero senza (quello della card) e contandole.
// Nessuna soglia né candidato: si segnano dall'interruttore del movimento.
export const unaTantumAnno = (anno, oggi = todayISO()) => {
  const p = periodoAnno(String(anno), oggi);
  const b = bilancioTra(p.da, p.a);
  const dentro = (m) => m.data >= p.da && m.data <= p.a;
  const movimenti = state.movimenti.filter(m => dentro(m) && eUnaTantum(m))
    .sort((x, y) => y.data.localeCompare(x.data));
  const liberoCon = round2(b.risparmiato - b.capitaleDebito);
  return {
    anno: String(anno), periodo: p, movimenti,
    entrate: b.entrateStraordinarie, spese: b.spesoStraordinario,
    tassoSenza: b.tassoLibero,
    tassoCon: b.entrate > 0 ? round2(liberoCon / b.entrate * 100) : null,
  };
};

// anni con movimenti, dal più recente (per il selettore dell'anno)
export const anniConMovimenti = (oggi = todayISO()) => {
  const anni = new Set(state.movimenti.filter(m => m.data <= oggi).map(m => m.data.slice(0, 4)));
  anni.add(oggi.slice(0, 4));
  return [...anni].sort().reverse();
};

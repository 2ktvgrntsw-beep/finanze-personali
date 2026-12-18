// fiscoService.js — Deduzioni e detrazioni, anno per anno.
//
// Il fisco è una sezione a sé (Altro → Sezioni) ma NON ha dati suoi: legge lo stesso
// stato di Stipendi. Le buste stanno in state.stipendi, i 730 in dichiarazioni.js, e
// tutte e due le sezioni leggono da lì. Separare le pagine non separa i dati: se
// inserisci una busta, il fisco lo sa nello stesso istante.
//
// DEDUZIONI E DETRAZIONI NON SONO LA STESSA COSA, e la sezione le tiene distinte:
//  · una DEDUZIONE abbassa il reddito su cui si calcola l'imposta. Vale quanto la tua
//    aliquota marginale: 1.000 EUR dedotti a chi sta nel 35% valgono 350 EUR.
//  · una DETRAZIONE abbassa l'imposta già calcolata, euro su euro.

import { dichiarazioni, dichiarazioneDi, creditiInMaturazione, dedottoDi } from '../core/dichiarazioni.js';
import { round2 } from '../core/utils.js';
import { rimborsoDi, verificaFiscale } from './stipendiService.js';

// ─────────────────────────────────────────────────────────────────────────────
// DEDUZIONI di un anno.
//
// Attenzione a un fatto che il prospetto 730 nasconde: il rigo "Oneri deducibili" è
// zero in nove anni su dieci, ma NON perché non ci siano deduzioni. I contributi a
// previdenza complementare li deduce il sostituto d'imposta direttamente in busta,
// quindi al 730 il reddito di lavoro dipendente arriva già al netto: nel modello
// restano nel rigo E27 come informazione, non fra gli oneri che abbattono il reddito
// in dichiarazione — l'hanno già abbattuto prima.
//
// Elencare solo il rigo 13 avrebbe mostrato quasi sempre una riga vuota. Qui invece
// stanno tutte e tre le cose che riducono davvero l'imponibile, ognuna con la sua
// provenienza. Il DETTAGLIO della previdenza (plafond, recupero da prima occupazione)
// non sta qui: vive nella sezione Stipendi, che è il posto dove ci si ragiona.
// ─────────────────────────────────────────────────────────────────────────────
export const deduzioniAnno = (anno) => {
  const d = dichiarazioneDi(anno);
  if (!d) return null;
  const voci = [
    { k: 'previdenza', nome: 'Previdenza complementare', val: dedottoDi(d),
      nota: 'già dedotta in busta' },
    { k: 'abitazione', nome: 'Abitazione principale', val: d.deduzioneAbit || 0,
      nota: 'rendita catastale' },
    { k: 'altri', nome: 'Altri oneri deducibili', val: d.oneriDeducibili || 0,
      nota: 'rigo 13 del prospetto' },
  ].filter(v => v.val > 0);
  const totale = round2(voci.reduce((s, v) => s + v.val, 0));
  return {
    anno: d.anno, voci, totale,
    redditoComplessivo: d.redditoComplessivo, imponibile: d.imponibile,
    // quanto vale davvero una deduzione: dipende dall'aliquota marginale dell'anno
    aliquotaMarginale: _marginaleDi(d.imponibile, d.anno),
    risparmioStimato: round2(totale * _marginaleDi(d.imponibile, d.anno) / 100),
  };
};

const _marginaleDi = (imponibile, anno) => {
  const sc = anno <= 2021 ? [[15000, 23], [28000, 27], [55000, 38], [75000, 41], [Infinity, 43]]
    : anno <= 2023 ? [[15000, 23], [28000, 25], [50000, 35], [Infinity, 43]]
      : [[28000, 23], [50000, 35], [Infinity, 43]];
  for (const [lim, al] of sc) if (imponibile <= lim) return al;
  return sc[sc.length - 1][1];
};

// ─────────────────────────────────────────────────────────────────────────────
// DETRAZIONI, anno per anno, con la composizione presa dal prospetto.
// ─────────────────────────────────────────────────────────────────────────────
const VOCI_DETR = [
  ['recupero', 'Recupero edilizio', '#22E39A'],
  ['arredo', 'Bonus arredo', '#5FC3FF'],
  ['lavDip', 'Lavoro dipendente', '#2E9BFF'],
  ['oneri', 'Oneri e erogazioni liberali', '#FFB020'],
  ['ulteriore', 'Ulteriore detrazione', '#7B6CFF'],
  ['altre', 'Altre detrazioni', '#9AA7BD'],
];

export const detrazioniAnnuali = () => dichiarazioni().slice().sort((a, b) => b.anno - a.anno).map(d => {
  const voci = VOCI_DETR
    .map(([k, nome, colore]) => ({ k, nome, colore, val: round2(d.detr[k] || 0) }))
    .filter(v => v.val > 0);
  const sommaVoci = round2(voci.reduce((s, v) => s + v.val, 0));
  // il totale del prospetto comprende anche crediti d'imposta minori che non hanno una
  // riga propria (es. credito prima casa under 36): li dichiaro invece di nasconderli
  const resto = round2(d.detr.totale - sommaVoci);
  return {
    anno: d.anno, voci, totale: round2(d.detr.totale),
    resto: Math.abs(resto) > 0.5 ? resto : 0,
    impostaLorda: d.impostaLorda, impostaNetta: d.impostaNetta,
    // quanto pesano: senza detrazioni avresti pagato questo in più
    quotaSuLorda: d.impostaLorda ? Math.round(d.detr.totale / d.impostaLorda * 100) : 0,
  };
});

// ─────────────────────────────────────────────────────────────────────────────
// ATTESO NELL'ANNO IN CORSO: non un numero calato dall'alto, ma la somma di rate
// già maturate, ognuna con il suo intervento e la sua posizione nel piano decennale.
// ─────────────────────────────────────────────────────────────────────────────
export const attesoAnno = (anno) => {
  const a = Number(anno) || new Date().getFullYear();
  const c = creditiInMaturazione(a);
  const riga = c.righe.find(r => r.anno === a);
  if (!riga) return null;
  const dopo = c.righe.find(r => r.anno === a + 1);
  return {
    anno: a, voci: riga.voci, totale: riga.tot,
    prossimoAnno: dopo ? dopo.tot : 0,
    scalino: dopo ? round2(riga.tot - dopo.tot) : riga.tot,
    ultimoAnno: c.ultimoAnno, residuoTotale: c.residuoTotale,
    // il 730 di quest'anno non c'è ancora: è una previsione basata sulle rate note
    dichiarato: !!dichiarazioneDi(a),
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// PROSPETTO DI UN 730 (3.67): la pagina Dichiarazioni racconta un anno alla volta,
// nell'ordine del modello. Ogni riga "meno" porta con se' le sue voci, cosi' la somma
// si legge senza saltare fra tre tabelle diverse.
//   tipo: 'base' (punto di partenza) · 'meno' (si toglie) · 'tappa' (subtotale) · 'saldo'
// ─────────────────────────────────────────────────────────────────────────────
export const prospetto730 = (anno) => {
  const d = dichiarazioneDi(Number(anno));
  if (!d) return null;
  const righe = [{ k: 'complessivo', nome: 'Reddito complessivo', val: d.redditoComplessivo, tipo: 'base' }];
  const ded = [
    { nome: 'Abitazione principale', val: d.deduzioneAbit || 0 },
    { nome: 'Oneri deducibili', val: d.oneriDeducibili || 0 },
  ].filter(v => v.val > 0);
  if (ded.length) righe.push({ k: 'deduzioni', nome: 'Deduzioni', val: -round2(ded.reduce((t, v) => t + v.val, 0)), tipo: 'meno', voci: ded });
  righe.push({ k: 'imponibile', nome: 'Reddito imponibile', val: d.imponibile, tipo: 'tappa' });
  righe.push({ k: 'lorda', nome: 'IRPEF lorda', val: d.impostaLorda, tipo: 'base' });
  const det = detrazioniAnnuali().find(x => x.anno === d.anno);
  const vociDet = [...det.voci.map(v => ({ nome: v.nome, val: v.val })),
    ...(det.resto ? [{ nome: 'Altri crediti d\'imposta', val: det.resto }] : [])];
  righe.push({ k: 'detrazioni', nome: 'Detrazioni', val: -det.totale, tipo: 'meno', voci: vociDet });
  righe.push({ k: 'netta', nome: 'IRPEF netta', val: d.impostaNetta, tipo: 'tappa' });
  righe.push({ k: 'ritenute', nome: 'Ritenute in busta', val: -d.ritenute, tipo: 'meno' });
  const credito = d.differenza < 0;
  righe.push({ k: 'saldo', nome: credito ? 'A credito' : 'A debito', val: Math.abs(d.differenza), tipo: 'saldo' });

  const ded730 = deduzioniAnno(d.anno);
  const prev = ded730.voci.find(v => v.k === 'previdenza');
  const v = verificaFiscale().find(x => x.anno === d.anno) || {};
  const avvisi = [
    ...(Math.abs(v.scartoArchivio || 0) > 1
      ? [`Le buste sommano ${round2(v.sommaIrpef)} € di IRPEF contro ${round2(d.ritenute)} € certificati.`] : []),
    ...(v.daVerificare || []),
  ];
  return {
    anno: d.anno, presentata: d.presentata, righe, credito,
    aliquotaReale: d.redditoComplessivo ? round2(d.impostaNetta / d.redditoComplessivo * 100) : 0,
    rimborso: rimborsoDi(d.anno),
    // la previdenza complementare e' gia' fuori dal reddito complessivo: si dice a parte
    previdenzaInBusta: prev ? prev.val : 0,
    risparmioDeduzioni: ded730.voci.length ? ded730.risparmioStimato : 0,
    aliquotaMarginale: ded730.aliquotaMarginale,
    avvisi,
    // informazione, non avviso: con due datori nello stesso anno il conguaglio lo fa il 730
    note: v.piuDatori ? ['Due datori: conguaglio nel 730.'] : [],
  };
};

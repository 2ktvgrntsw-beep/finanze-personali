// tests/fixture/backupProva.mjs — Un backup di PROVA, con dati tutti INVENTATI.
//
// Dalla 3.66 il codice dell'app non contiene piu' nessun dato: tutto arriva dal backup
// dell'utente. I test (unitari ed e2e) partono da qui, un backup JSON nello stesso
// formato di "Backup completo", generato ogni volta uguale (numeri pseudo-casuali con
// seme fisso) dal 1/1/2022 al giorno indicato.
//
// Nomi e importi sono di fantasia: due datori ("Alfa Spa" fino ad aprile 2024, poi
// "Beta Srl"), un conto corrente, un salvadanaio, due conti investimento con tre PAC,
// un mutuo, un prestito auto, bollette bimestrali di un fornitore inventato, 730 dal
// 2022 al 2025 coerenti con le buste e con gli scaglioni IRPEF veri.
//
// Uso:  import { backupProva } from './fixture/backupProva.mjs';
//       const b = backupProva();            // fino a oggi
//       const b = backupProva('2026-06-18'); // fino a quel giorno

import { irpefPerScaglioni, detrazioneLavoroDipendente } from '../../js/core/dichiarazioni.js';
import { _normDesc, classificazioneSuggerimento } from '../../js/services/suggerimentiService.js';
import { recordFisco } from '../../js/core/fiscoDati.js';

// ── numeri pseudo-casuali riproducibili ────────────────────────────────────────
const generatore = (seme) => () => {
  seme |= 0; seme = seme + 0x6D2B79F5 | 0;
  let t = Math.imul(seme ^ seme >>> 15, 1 | seme);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
const r2 = (x) => Math.round(x * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
const iso = (a, m, g) => `${a}-${pad(m)}-${pad(Math.min(g, new Date(a, m, 0).getDate()))}`;

export const DATORI_PROVA = ['Alfa Spa', 'Beta Srl'];
export const CONTI_PROVA = {
  corrente: 'Conto Corrente', carta: 'Carta Prepagata', salvadanaio: 'Salvadanaio',
  banca: 'Banca Invest', exchange: 'Exchange', casa: 'Casa',
};
export const STRUMENTI_PROVA = { fondi: 'PAC Fondi', etf: 'PAC ETF World', crypto: 'PAC Crypto' };

// rata di un piano alla francese
const rataPiano = (capitale, tassoAnnuo, mesi) => {
  const i = tassoAnnuo / 100 / 12;
  return r2(capitale * i / (1 - Math.pow(1 + i, -mesi)));
};

export const backupProva = (fino = null) => {
  const oggi = fino || (() => { const d = new Date(); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); })();
  const [aOggi, mOggi] = oggi.split('-').map(Number);
  const rnd = generatore(20260101);
  const tra = (a, b) => a + rnd() * (b - a);

  const movimenti = [];
  let nMov = 0;
  const mov = (m) => {
    if (m.data > oggi) return;
    movimenti.push({
      id: `prova-${++nMov}`, data: m.data, annomese: m.data.slice(0, 7), tipo: m.tipo,
      macro: m.macro || '', cat: m.cat || '', sub: m.sub || '', conto: m.conto || CONTI_PROVA.corrente,
      contoDest: m.contoDest || '', tag: m.tag || [], desc: m.desc || '', note: '', imp: r2(m.imp),
      origine: 'storico', ...(m.strumentoId ? { strumentoId: m.strumentoId } : {}),
    });
  };

  // ── conti (gli id in ordine: IndexedDB li restituisce per chiave, e il primo conto di
  // liquidita' e' quello proposto per un movimento nuovo) ──────────────────────────
  const conto = (id, nome, tipo, saldo, ordine) => ({
    id, nome, tipo, saldo_iniziale: saldo, data_saldo: '2022-01-01', possessoData: '2022-01-01',
    ordine, note: '', attivo: true,
  });
  const conti = [
    conto('c1-corrente', CONTI_PROVA.corrente, 'liquidita', 8000, 0),
    conto('c2-carta', CONTI_PROVA.carta, 'liquidita', 200, 1),
    conto('c3-salvadanaio', CONTI_PROVA.salvadanaio, 'risparmio', 2000, 2),
    conto('c4-banca', CONTI_PROVA.banca, 'investimenti', 0, 3),
    conto('c5-exchange', CONTI_PROVA.exchange, 'investimenti', 0, 4),
    conto('c6-casa', CONTI_PROVA.casa, 'asset', 200000, 5),
  ];
  const strumenti = [
    { id: 's-fondi', nome: STRUMENTI_PROVA.fondi, contoId: 'c4-banca', tipologia: 'Fondi' },
    { id: 's-etf', nome: STRUMENTI_PROVA.etf, contoId: 'c4-banca', tipologia: 'ETF' },
    { id: 's-crypto', nome: STRUMENTI_PROVA.crypto, contoId: 'c5-exchange', tipologia: 'Crypto' },
  ].map(s => ({ ...s, chiavi: [{ cat: s.tipologia, sub: s.nome }], chiuso: false, eventi: [], creato: '2022-01-01' }));

  // ── mutuo e prestito ─────────────────────────────────────────────────────────
  const mutuo = {
    id: 'mutuo-principale', nome: 'Mutuo casa', importo_iniziale: 150000, tasso: 2.5, durata_mesi: 300,
    rata: rataPiano(150000, 2.5, 300), data_inizio: '2022-03-05', quota_utente: 100, banca: 'Banca di prova',
    giorno_addebito: 5, conto: CONTI_PROVA.corrente, macro: 'Casa', cat: 'Affitto/Mutuo', sub: 'Rata Mutuo',
    descMovimento: 'Rata mutuo',
  };
  const prestito = {
    id: 'fin-0', nome: 'Prestito auto', importo_iniziale: 10000, tasso: 4, durata_mesi: 48,
    rata: rataPiano(10000, 4, 48), data_inizio: '2023-08-10', quota_utente: 100, conto: CONTI_PROVA.corrente,
    macro: 'Trasporti', cat: 'Rate Auto', sub: '', descMovimento: 'Rata prestito auto', attivo: true,
  };

  // ── buste paga ───────────────────────────────────────────────────────────────
  const stipendi = [];
  const busta = (anno, mese, datore, lordo, tredicesima = false) => {
    const inps = r2(lordo * 0.0919);
    const fondoDip = tredicesima ? 0 : 56, fondoAz = tredicesima ? 0 : 62, tfr = tredicesima ? 0 : r2(lordo * 0.0691);
    const imponibile = r2(lordo - inps - fondoDip);
    const irpefLorda = r2(irpefPerScaglioni(imponibile * 13, anno) / 13);
    // detrazione per lavoro dipendente come la applica il datore: quella annua di legge
    // (sul reddito dell'anno, ~13 imponibili) divisa sui dodici mesi ordinari
    const detrazioni = tredicesima ? 0 : r2(detrazioneLavoroDipendente(imponibile * 13, anno) / 12);
    const irpefNetta = r2(irpefLorda - detrazioni);
    const addReg = tredicesima ? 0 : 48, addCom = tredicesima ? 0 : 18;
    const trattenute = r2(inps + irpefNetta + addReg + addCom + fondoDip);
    const id = `${anno}-${pad(mese)}-${datore}${tredicesima ? '-13' : ''}`;
    stipendi.push({
      id, periodoId: `${anno}-${pad(mese)}`, anno, mese, periodo: `${anno}-${pad(mese)}`, datore, fonte: 'prova',
      ...(tredicesima ? { tipo: 'tredicesima' } : {}),
      netto: r2(lordo - trattenute), lordo, trattenute, partite_di_giro: 0,
      imponibile_inps: lordo, imponibile_irpef: imponibile, contributi_inps: inps,
      irpef_lorda: irpefLorda, detrazioni, irpef_netta: irpefNetta,
      addizionale_regionale: addReg, addizionale_comunale: addCom,
      rimborso_730: 0, rimborso_730_anno: null, tfr_a_fondo_pensione: tfr,
      cometa_dipendente: fondoDip, cometa_azienda: fondoAz, premi_detassati: 0,
      tredicesima_inclusa: false, cessazione: false, addebiti_netti: 0, voci_notevoli: [],
    });
  };
  // l'ultima busta e' quella del mese chiuso (o di questo mese, dopo il 27)
  const ultimaBusta = (a, m) => a * 100 + m < aOggi * 100 + mOggi || (a * 100 + m === aOggi * 100 + mOggi && oggi.slice(8) >= '27');
  for (let a = 2022; a <= aOggi; a++) {
    for (let m = 1; m <= 12; m++) {
      if (!ultimaBusta(a, m)) continue;
      const datore = a * 100 + m <= 202404 ? DATORI_PROVA[0] : DATORI_PROVA[1];
      const lordo = datore === DATORI_PROVA[0] ? 2800 + (a - 2022) * 60 : 3300 + (a - 2024) * 80;
      busta(a, m, datore, lordo);
      if (m === 12) busta(a, m, datore, lordo, true);   // tredicesima in busta a parte
    }
  }

  // ── 730 coerenti con le buste (2022-2025), CU, un intervento edilizio ─────────
  const interventi = [{ tipo: 'Recupero edilizio', annoSpesa: 2022, spesa: 8000, rate: 10 }];
  const dichiarazioni = [], certificati = [];
  for (let a = 2022; a <= Math.min(2025, aOggi - 1); a++) {
    const buste = stipendi.filter(b => b.anno === a);
    const somma = (k) => buste.reduce((s, b) => s + (b[k] || 0), 0);
    const imponibile = Math.round(somma('imponibile_irpef'));
    const impostaLorda = Math.round(irpefPerScaglioni(imponibile, a));
    const detr = { lavDip: Math.round(somma('detrazioni')), oneri: 120, recupero: 400, arredo: 0, ulteriore: 0, altre: 0 };
    detr.totale = detr.lavDip + detr.oneri + detr.recupero;
    const impostaNetta = impostaLorda - detr.totale;
    const ritenute = Math.round(somma('irpef_netta'));
    const fondo = Math.round(somma('cometa_dipendente') + somma('cometa_azienda'));
    dichiarazioni.push({
      anno: a, presentata: a + 1, lavDip: imponibile, altriRedditi: 0, abitPrinc: 0,
      redditoComplessivo: imponibile, deduzioneAbit: 0, oneriDeducibili: 0, imponibile, impostaLorda,
      detr, impostaNetta, ritenute, differenza: impostaNetta - ritenute,
      addRegDovuta: Math.round(somma('addizionale_regionale')), addRegCert: Math.round(somma('addizionale_regionale')),
      addComDovuta: Math.round(somma('addizionale_comunale')), addComCert: Math.round(somma('addizionale_comunale')),
      rimborsoBusta: Math.max(0, ritenute - impostaNetta), trattenutoBusta: 0,
      cometaOrdinario: fondo, cometaPrimaOccupazione: 0, interessiMutuo: 0,
    });
    for (const datore of [...new Set(buste.map(b => b.datore))]) {
      const bd = buste.filter(b => b.datore === datore);
      const s = (k) => r2(bd.reduce((t, b) => t + (b[k] || 0), 0));
      certificati.push({ anno: a, datore, fonte: 'busta', imponibile: s('imponibile_irpef'), irpefLorda: s('irpef_lorda'),
        detrazioni: s('detrazioni'), irpefTrattenuta: s('irpef_netta'), addReg: s('addizionale_regionale'), addCom: s('addizionale_comunale') });
    }
  }
  // il rimborso del 730 arriva nella busta di luglio dell'anno dopo
  for (const d of dichiarazioni) {
    const b = stipendi.find(x => x.anno === d.presentata && x.mese === 7 && !x.tipo);
    if (b) { b.rimborso_730 = d.rimborsoBusta; b.rimborso_730_anno = d.anno; }
  }

  // ── movimenti ────────────────────────────────────────────────────────────────
  for (const b of stipendi) {
    mov({ data: iso(b.anno, b.mese, b.tipo ? 20 : 27), tipo: 'entrata', macro: 'Entrate', cat: 'Stipendio',
      sub: b.tipo ? 'Tredicesima' : '', imp: b.netto, desc: `Stipendio ${b.datore}` });
    if (b.rimborso_730) mov({ data: iso(b.anno, b.mese, 27), tipo: 'entrata', macro: 'Entrate', cat: 'Rimborsi', imp: b.rimborso_730, desc: 'Rimborso 730' });
  }
  for (let a = 2022; a <= aOggi; a++) {
    for (let m = 1; m <= 12; m++) {
      if (a * 100 + m > aOggi * 100 + mOggi) break;
      for (const g of [3, 10, 17, 24]) mov({ data: iso(a, m, g), tipo: 'spesa', macro: 'Cibo', cat: 'Spesa Alimentare', imp: tra(55, 120), desc: 'Supermercato' });
      for (const g of [6, 21]) mov({ data: iso(a, m, g), tipo: 'spesa', macro: 'Trasporti', cat: 'Carburante', imp: tra(45, 70), desc: 'Benzina', conto: CONTI_PROVA.carta });
      for (const g of [12, 26]) mov({ data: iso(a, m, g), tipo: 'spesa', macro: 'Tempo Libero', cat: 'Ristoranti', imp: tra(30, 80), desc: 'Pizzeria', tag: m === 8 ? [`Mare${a}`] : [] });
      mov({ data: iso(a, m, 15), tipo: 'spesa', macro: 'Abbonamenti', cat: 'Abbonamenti TV', imp: 12.99, desc: 'Streaming' });
      if (m % 3 === 0) mov({ data: iso(a, m, 9), tipo: 'spesa', macro: 'Salute', cat: 'Farmaci', imp: tra(10, 40), desc: 'Farmacia' });
      if (m === 8) mov({ data: iso(a, m, 5), tipo: 'spesa', macro: 'Viaggi', cat: 'Hotel', imp: tra(600, 1100), desc: 'Albergo al mare', tag: [`Mare${a}`] });
      if (m % 2 === 0) mov({ data: iso(a, m, 18), tipo: 'spesa', macro: 'Casa', cat: 'Utenze', sub: 'Luce', imp: tra(70, 110), desc: 'Bolletta luce' });
      // trasferimenti: salvadanaio e PAC
      mov({ data: iso(a, m, 28), tipo: 'trasferimento', macro: 'Trasferimenti', cat: 'Giroconto', imp: 300, desc: 'Giroconto salvadanaio', contoDest: CONTI_PROVA.salvadanaio });
      mov({ data: iso(a, m, 2), tipo: 'trasferimento', macro: 'Investimenti', cat: 'Fondi', sub: STRUMENTI_PROVA.fondi, imp: 200,
        desc: `Versamento ${STRUMENTI_PROVA.fondi}`, contoDest: CONTI_PROVA.banca, strumentoId: 's-fondi' });
      mov({ data: iso(a, m, 2), tipo: 'trasferimento', macro: 'Investimenti', cat: 'Crypto', sub: STRUMENTI_PROVA.crypto, imp: 50,
        desc: `Versamento ${STRUMENTI_PROVA.crypto}`, contoDest: CONTI_PROVA.exchange, strumentoId: 's-crypto' });
      if (a <= 2024) mov({ data: iso(a, m, 4), tipo: 'trasferimento', macro: 'Investimenti', cat: 'ETF', sub: STRUMENTI_PROVA.etf, imp: 100,
        desc: `Versamento ${STRUMENTI_PROVA.etf}`, contoDest: CONTI_PROVA.banca, strumentoId: 's-etf' });
    }
  }
  // una tantum: cambio d'auto nel 2023
  mov({ data: '2023-07-20', tipo: 'spesa', macro: 'Trasporti', cat: 'Auto', imp: 15000, desc: 'Auto nuova', tag: ['una tantum'] });
  mov({ data: '2023-07-22', tipo: 'entrata', macro: 'Entrate', cat: 'Vendite', imp: 5000, desc: 'Vendita auto usata', tag: ['una tantum'] });
  // rate di mutuo e prestito passate (quelle da oggi in poi le genera la ricorrenza)
  for (const [p, cat] of [[mutuo, mutuo.cat], [prestito, prestito.cat]]) {
    const [sa, sm] = p.data_inizio.split('-').map(Number);
    for (let i = 0; i < p.durata_mesi; i++) {
      const a = sa + Math.floor((sm - 1 + i) / 12), m = (sm - 1 + i) % 12 + 1;
      const data = iso(a, m, p.giorno_addebito || Number(p.data_inizio.slice(8)));
      if (data >= oggi) break;
      mov({ data, tipo: 'spesa', macro: p.macro, cat, sub: p.sub, imp: p.rata, desc: p.descMovimento });
    }
  }
  movimenti.sort((a, b) => a.data.localeCompare(b.data));

  // ── categorie: tutte quelle usate ─────────────────────────────────────────────
  const viste = new Set(), categorie = [];
  for (const m of movimenti) {
    for (const [cat, sub] of [[m.cat, ''], [m.cat, m.sub]]) {
      const k = `${m.macro}|${cat}|${sub}`;
      if (!m.macro || viste.has(k)) continue;
      viste.add(k);
      categorie.push({ id: `cat-${categorie.length + 1}`, macro: m.macro, cat, sub, attiva: true });
    }
  }

  // ── suggerimenti: come li impara l'app dai movimenti ─────────────────────────
  const conteggi = {};
  for (const m of movimenti) {
    const chiave = _normDesc(m.desc);
    if (!chiave) continue;
    const combo = JSON.stringify(classificazioneSuggerimento(m));
    (conteggi[chiave] ||= { desc: m.desc, combos: {} }).combos[combo] = (conteggi[chiave]?.combos[combo] || 0) + 1;
  }
  const suggerimenti = Object.entries(conteggi).map(([chiave, v]) => {
    const [combo, n] = Object.entries(v.combos).sort((a, b) => b[1] - a[1])[0];
    return { chiave, desc: v.desc, classificazione: JSON.parse(combo), occorrenze: n, ultimoUso: oggi };
  });

  // ── energia: bollette bimestrali e consumi mensili ───────────────────────────
  const bollette = [], consumiMensili = [];
  for (let a = 2022; a <= aOggi; a++) {
    for (let m = 1; m <= 12; m++) {
      const fineMese = iso(a, m, 31);
      if (fineMese >= oggi) break;
      const kwh = Math.round(tra(120, 200)), f1 = Math.round(kwh * 0.35), f2 = Math.round(kwh * 0.3);
      consumiMensili.push({ id: `${a}-${pad(m)}`, anno: a, mese: m, kwh, fonte: 'bolletta', conferme: 1, f1, f2, f3: kwh - f1 - f2 });
      if (m % 2 === 0) {
        const due = consumiMensili.slice(-2);
        const kwhTot = due.reduce((s, c) => s + c.kwh, 0);
        const materia = r2(kwhTot * 0.12), trasporto = r2(kwhTot * 0.04), oneri = r2(kwhTot * 0.03), accise = r2(kwhTot * 0.0227);
        const iva = r2((materia + trasporto + oneri + accise) * 0.10);
        bollette.push({
          id: `boll-${a}-${pad(m)}`, numero: `P${a}${pad(m)}`, dal: iso(a, m - 1, 1), al: fineMese,
          giorni: Math.round((new Date(fineMese) - new Date(iso(a, m - 1, 1))) / 86400000) + 1,
          fornitore: 'Luce di Prova', offerta: 'Prezzo fisso', tariffa: 'Bioraria',
          kwhTot, kwhF1: due.reduce((s, c) => s + c.f1, 0), kwhF2: due.reduce((s, c) => s + c.f2, 0), kwhF3: due.reduce((s, c) => s + c.f3, 0),
          totale: r2(materia + trasporto + oneri + accise + iva), materia, trasporto, oneri, accise, iva,
          canone: null, bonus: 0, altri: 0, completa: true, note: '',
        });
      }
    }
  }

  // ── il resto ─────────────────────────────────────────────────────────────────
  const prossimoMese = iso(mOggi === 12 ? aOggi + 1 : aOggi, mOggi === 12 ? 1 : mOggi + 1, 15);
  const ricorrenti = [{
    id: 'ric-palestra', nome: 'Palestra', tipo: 'spesa', frequenza: 'mensile', giorno: 15, imp: 40,
    macro: 'Salute', cat: 'Sport', sub: '', conto: CONTI_PROVA.corrente, contoDest: '', tag: [], desc: 'Palestra',
    modalita: 'fisso', soglia: null, isRegola: false, attiva: true, dataInizio: prossimoMese, prossima: prossimoMese,
    fineTipo: 'mai', fineData: null, fineConteggio: null, generati: 0, origineMutuo: null, ultimaGenerazione: null,
  }];
  const natura = [
    { chiave: 'Cibo›Spesa Alimentare', valore: 'B' }, { chiave: 'Casa›Utenze', valore: 'B' },
    { chiave: 'Tempo Libero›Ristoranti', valore: 'D' }, { chiave: 'Viaggi›Hotel', valore: 'D' },
    { chiave: '__tettoDesideri', valore: 25 },
  ];

  return {
    _formato: 'finanze-backup', _versione: 1, _data: `${oggi}T12:00:00.000Z`,
    movimenti, conti, categorie, tag: [], ricorrenti, regole: [], snapshot: [],
    mutuo: [mutuo], finanziamenti: [prestito], eventiMutuo: [], suggerimenti, bollette,
    obiettivi: [{ anno: aOggi, target: 15000 }],
    panieri: [{ id: 'pan-auto', nome: 'Auto', voci: [{ macro: 'Trasporti', cat: 'Carburante' }, { macro: 'Trasporti', cat: 'Rate Auto' }, { macro: 'Trasporti', cat: 'Auto' }] }],
    stipendi, consumiMensili, strumenti, natura,
    fisco: recordFisco({ dichiarazioni, certificati, interventi }),
  };
};

// Il backup come file da dare a un <input type="file"> (Playwright setInputFiles).
export const fileBackupProva = (fino = null) => ({
  name: 'backup_prova.json', mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(backupProva(fino))),
});

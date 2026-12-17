// fiscoSeedData.js — I DATI FISCALI PERSONALI che arrivano col codice: 730, CU/conguagli
// e interventi edilizi in detrazione. Dalla 3.65 NON sono piu' letti da qui: al primo
// avvio seedFisco.js li copia nello store 'fisco' (che entra nel backup) e l'app li
// legge da state.fisco. Questo file esiste solo per quella prima copia e sparira' col
// passo 2 del piano privacy (docs/piano-privacy.md).

// ═══ MODELLI 730 ══════════════════════════════════════════════════════════════
// dichiarazioni.js — I MODELLI 730, anno d'imposta per anno d'imposta.
//
// Perche' esiste questo file. Fino alla versione 3.29 la sezione Stipendi conosceva
// solo quello che passa dalla busta paga: imponibile, IRPEF, addizionali, Cometa. La
// busta pero' vede una fetta sola. Il 730 chiude il cerchio, e lo fa con tre dati che
// dalla busta non si ricavano in nessun modo:
//   1. le DETRAZIONI vere (recupero edilizio, arredo, oneri): in busta ci sono solo
//      quelle da lavoro dipendente, che sono meno di un terzo del totale;
//   2. il REDDITO COMPLESSIVO, che comprende abitazione principale e altri redditi;
//   3. il SALDO: ritenute contro imposta netta, cioe' quanto e' tornato indietro.
//
// GERARCHIA DELLE FONTI: 730 > conguaglio di busta > CU. Dove c'e' la dichiarazione,
// e' lei a comandare; le altre restano come riscontro.
//
// Come e' stato prodotto: parsing del prospetto di liquidazione 730-3 dei PDF scaricati
// dall'Agenzia delle Entrate. Ogni riga e' stata verificata su TRE identita' contabili
// (vedi verificaIdentita() in fondo): imposta lorda - detrazioni = imposta netta,
// ritenute - imposta netta = -differenza, e imposta lorda = scaglioni dell'anno
// applicati all'imponibile. Tutti e dieci gli anni tornano all'euro.
//
// Gli importi sono arrotondati all'euro perche' cosi' stanno nel modello: il 730
// ragiona in euro interi, non in centesimi.

export const DICHIARAZIONI_SEED = [
  { anno: 2016, presentata: 2017,
    lavDip: 19593, altriRedditi: 0, abitPrinc: 0,
    redditoComplessivo: 19593, deduzioneAbit: 0, oneriDeducibili: 0,
    imponibile: 19593, impostaLorda: 4690,
    detr: { lavDip: 1011, oneri: 122, recupero: 0, arredo: 0, ulteriore: 0, altre: 0, totale: 1133 },
    impostaNetta: 3557, ritenute: 3679, differenza: -122,
    addRegDovuta: 288, addRegCert: 288, addComDovuta: 157, addComCert: 157,
    rimborsoBusta: 122, trattenutoBusta: 0,
    cometaOrdinario: 0, cometaPrimaOccupazione: 0, interessiMutuo: 0 },
  { anno: 2017, presentata: 2018,
    lavDip: 28322, altriRedditi: 0, abitPrinc: 0,
    redditoComplessivo: 28322, deduzioneAbit: 0, oneriDeducibili: 0,
    imponibile: 28322, impostaLorda: 7082,
    detr: { lavDip: 966, oneri: 103, recupero: 1759, arredo: 0, ulteriore: 0, altre: 0, totale: 2828 },
    impostaNetta: 4254, ritenute: 6111, differenza: -1857,
    addRegDovuta: 457, addRegCert: 457, addComDovuta: 227, addComCert: 227,
    rimborsoBusta: 1857, trattenutoBusta: 0,
    cometaOrdinario: 0, cometaPrimaOccupazione: 863, interessiMutuo: 0 },
  { anno: 2018, presentata: 2019,
    lavDip: 29721, altriRedditi: 0, abitPrinc: 135,
    redditoComplessivo: 29856, deduzioneAbit: 135, oneriDeducibili: 0,
    imponibile: 29721, impostaLorda: 7614,
    detr: { lavDip: 916, oneri: 844, recupero: 1860, arredo: 500, ulteriore: 0, altre: 0, totale: 4120 },
    impostaNetta: 3494, ritenute: 6696, differenza: -3202,
    addRegDovuta: 485, addRegCert: 485, addComDovuta: 238, addComCert: 238,
    rimborsoBusta: 3202, trattenutoBusta: 0,
    cometaOrdinario: 0, cometaPrimaOccupazione: 961, interessiMutuo: 0 },
  { anno: 2019, presentata: 2020,
    lavDip: 35818, altriRedditi: 0, abitPrinc: 563,
    redditoComplessivo: 36381, deduzioneAbit: 563, oneriDeducibili: 0,
    imponibile: 35818, impostaLorda: 9931,
    detr: { lavDip: 693, oneri: 98, recupero: 1869, arredo: 500, ulteriore: 0, altre: 0, totale: 3160 },
    impostaNetta: 6771, ritenute: 7047, differenza: -276,
    addRegDovuta: 609, addRegCert: 511, addComDovuta: 176, addComCert: 150,
    rimborsoBusta: 124, trattenutoBusta: 0,
    cometaOrdinario: 1087, cometaPrimaOccupazione: 402, interessiMutuo: 0 },
  { anno: 2020, presentata: 2021,
    lavDip: 33607, altriRedditi: 253, abitPrinc: 659,
    redditoComplessivo: 34519, deduzioneAbit: 659, oneriDeducibili: 0,
    imponibile: 33860, impostaLorda: 9187,
    detr: { lavDip: 766, oneri: 95, recupero: 1875, arredo: 500, ulteriore: 500, altre: 0, totale: 3736 },
    impostaNetta: 5451, ritenute: 7812, differenza: -2361,
    addRegDovuta: 569, addRegCert: 564, addComDovuta: 163, addComCert: 190,
    rimborsoBusta: 2388, trattenutoBusta: 0,
    cometaOrdinario: 2029, cometaPrimaOccupazione: 0, interessiMutuo: 0 },
  { anno: 2021, presentata: 2022,
    lavDip: 38869, altriRedditi: 0, abitPrinc: 659,
    redditoComplessivo: 39528, deduzioneAbit: 659, oneriDeducibili: 0,
    imponibile: 38869, impostaLorda: 11090,
    detr: { lavDip: 583, oneri: 106, recupero: 1876, arredo: 500, ulteriore: 216, altre: 0, totale: 3281 },
    impostaNetta: 7809, ritenute: 10291, differenza: -2482,
    addRegDovuta: 671, addRegCert: 671, addComDovuta: 196, addComCert: 195,
    rimborsoBusta: 2423, trattenutoBusta: 0,
    cometaOrdinario: 2118, cometaPrimaOccupazione: 0, interessiMutuo: 0 },
  { anno: 2022, presentata: 2023,
    lavDip: 38376, altriRedditi: 0, abitPrinc: 659,
    redditoComplessivo: 39035, deduzioneAbit: 659, oneriDeducibili: 0,
    imponibile: 38376, impostaLorda: 10332,
    detr: { lavDip: 984, oneri: 158, recupero: 1876, arredo: 500, ulteriore: 0, altre: 0, totale: 3518 },
    impostaNetta: 6814, ritenute: 9347, differenza: -2533,
    addRegDovuta: 661, addRegCert: 661, addComDovuta: 250, addComCert: 309,
    rimborsoBusta: 2592, trattenutoBusta: 0,
    cometaOrdinario: 2354, cometaPrimaOccupazione: 0, interessiMutuo: 0 },
  { anno: 2023, presentata: 2024,
    lavDip: 46458, altriRedditi: 0, abitPrinc: 563,
    redditoComplessivo: 47021, deduzioneAbit: 563, oneriDeducibili: 45,
    imponibile: 46413, impostaLorda: 13145,
    detr: { lavDip: 308, oneri: 70, recupero: 1884, arredo: 500, ulteriore: 0, altre: 0, totale: 2762 },
    impostaNetta: 10383, ritenute: 12853, differenza: -2470,
    addRegDovuta: 824, addRegCert: 825, addComDovuta: 313, addComCert: 313,
    rimborsoBusta: 2470, trattenutoBusta: 0,
    cometaOrdinario: 2883, cometaPrimaOccupazione: 0, interessiMutuo: 0 },
  { anno: 2024, presentata: 2025,
    lavDip: 49550, altriRedditi: 0, abitPrinc: 563,
    redditoComplessivo: 50113, deduzioneAbit: 563, oneriDeducibili: 0,
    imponibile: 49550, impostaLorda: 13983,
    detr: { lavDip: 39, oneri: 93, recupero: 1888, arredo: 500, ulteriore: 0, altre: 0, totale: 2520 },
    impostaNetta: 11463, ritenute: 12919, differenza: -1456,
    addRegDovuta: 888, addRegCert: 779, addComDovuta: 336, addComCert: 302,
    rimborsoBusta: 1269, trattenutoBusta: 0,
    cometaOrdinario: 2973, cometaPrimaOccupazione: 0, interessiMutuo: 0 },
  { anno: 2025, presentata: 2026,
    lavDip: 52771, altriRedditi: 0, abitPrinc: 563,
    redditoComplessivo: 53334, deduzioneAbit: 563, oneriDeducibili: 0,
    imponibile: 52771, impostaLorda: 15332,
    detr: { lavDip: 0, oneri: 129, recupero: 1894, arredo: 500, ulteriore: 0, altre: 0, totale: 2523 },
    impostaNetta: 12809, ritenute: 18470, differenza: -5661,
    addRegDovuta: 1187, addRegCert: 1187, addComDovuta: 362, addComCert: 406,
    rimborsoBusta: 5705, trattenutoBusta: 0,
    cometaOrdinario: 3174, cometaPrimaOccupazione: 0, interessiMutuo: 0 },];

// ═══ CU E CONGUAGLI DI BUSTA ══════════════════════════════════════════════════
// fiscoUfficiale.js — DATO FISCALE CERTIFICATO DAL DATORE, anno per anno e datore per
// datore. E' la fonte di SECONDO livello: sopra c'e' il 730 (vedi dichiarazioni.js),
// che e' l'unico documento in cui il conto si chiude davvero.
//
// Due fonti, entrambe ufficiali:
//  · CU (Certificazione Unica) per gli anni 2017-2021 -> reddito (punto 1) e ritenute
//    IRPEF (punto 21). Le addizionali e le detrazioni non le riporto: nella CU stanno
//    in caselle che cambiano posizione fra un anno e l'altro e non voglio rischiare di
//    attribuire un importo al campo sbagliato.
//  · Riquadro CONGUAGLIO della busta di dicembre (o dell'ultima busta, se il rapporto
//    e' cessato in corso d'anno) per il 2022-2025.
//
// DUE LIMITI STRUTTURALI di questi dati, scoperti confrontandoli col 730 e per i quali
// NON vanno piu' usati da soli per dire "hai pagato troppo":
//
//  a) le detrazioni qui sono solo quelle da lavoro dipendente. Il grosso (recupero
//     edilizio ~1.880/anno, bonus arredo 500/anno, oneri) il datore non lo applica e
//     non lo vede. Sottrarre solo queste dall'IRPEF per scaglioni fa sembrare che tu
//     abbia pagato meno del dovuto quando e' esattamente il contrario.
//
//  b) negli anni con DUE datori la somma delle loro IRPEF lorde non e' l'IRPEF lorda
//     dell'anno. Nel 2024 Bonfiglioli ha tassato la sua fetta al 23% e Schneider la
//     propria al 35% secco (30.658,53 x 0,35 = 10.730,49 esatto): insieme 15.075 EUR
//     contro i 13.983 che risultano applicando gli scaglioni al reddito complessivo.
//     1.092 EUR di troppo, restituiti col 730. La progressivita' si ricompone solo
//     nella dichiarazione.
//
// ATTENZIONE alla riga 2025: 'irpefLorda' vale 18.469,96, cioe' ESATTAMENTE quanto le
// ritenute. Il 730/2026 dice invece che l'imposta lorda del 2025 e' 15.332 e la netta
// 12.809. O il campo e' stato letto dalla casella sbagliata del conguaglio, o Schneider
// ha trattenuto 3.138 EUR piu' del dovuto: finche' non si riapre la busta di dicembre
// 2025 il dato resta marcato come DA VERIFICARE e non viene usato per i confronti.


export const CERTIFICATI_SEED = [
  // anno, datore, fonte, imponibile, IRPEF trattenuta, (detrazioni/addizionali se note)
  { anno: 2017, datore: 'Marposs',     fonte: 'CU', imponibile: 28321.77, irpefTrattenuta: 6111.00 },
  { anno: 2018, datore: 'Marposs',     fonte: 'CU', imponibile: 29720.62, irpefTrattenuta: 6695.81 },
  { anno: 2019, datore: 'Marposs',     fonte: 'CU', imponibile: 16279.80, irpefTrattenuta: 3110.37 },
  { anno: 2019, datore: 'SASIB',       fonte: 'CU', imponibile: 19537.57, irpefTrattenuta: 3937.27 },
  { anno: 2020, datore: 'SASIB',       fonte: 'CU', imponibile: 33607.37, irpefTrattenuta: 7811.78 },
  { anno: 2021, datore: 'SASIB',       fonte: 'CU', imponibile: 38869.43, irpefTrattenuta: 10290.99 },
  { anno: 2022, datore: 'Bonfiglioli', fonte: 'busta', imponibile: 38376.15, irpefLorda: 10331.65, detrazioni: 984.17,  irpefTrattenuta: 9347.48,  addReg: 661.04,  addCom: 250.23 },
  { anno: 2023, datore: 'Bonfiglioli', fonte: 'busta', imponibile: 46457.62, irpefLorda: 13160.17, detrazioni: 307.51,  irpefTrattenuta: 12852.66, addReg: 825.09,  addCom: 238.20 },
  { anno: 2024, datore: 'Bonfiglioli', fonte: 'busta', imponibile: 18891.11, irpefLorda: 4344.96,  detrazioni: 1052.38, irpefTrattenuta: 3292.58,  addReg: 274.60,  addCom: 82.02 },
  { anno: 2024, datore: 'Schneider',   fonte: 'busta', imponibile: 30658.53, irpefLorda: 10730.49, detrazioni: 1104.65, irpefTrattenuta: 9625.84,  addReg: 504.37,  addCom: 188.74 },
  { anno: 2025, datore: 'Schneider',   fonte: 'busta', imponibile: 52771.31, irpefLorda: 18469.96, detrazioni: 0,       irpefTrattenuta: 18469.96, addReg: 1187.28, addCom: 305.15, daVerificare: 'IRPEF lorda da verificare (730: 15.332 €)' },
];

// ═══ DETRAZIONI PLURIENNALI ═══════════════════════════════════════════════════
// ─────────────────────────────────────────────────────────────────────────────
// DETRAZIONI PLURIENNALI — i bonus edilizi in corso, letti dal quadro E sezione III-A
// del 730/2026 (che elenca TUTTI gli interventi ancora in ammortamento).
// Ogni intervento si detrae al 50% in dieci rate annuali uguali: la prima nell'anno
// della spesa. Quello che conta e' che sono crediti GIA' ACQUISITI: si sa in anticipo,
// all'euro, quanto sconto fiscale arriva ogni anno fino all'ultima rata.
// Il bonus arredo e' agganciato all'intervento 2017 e vale 500 EUR l'anno dal 2018.
// ─────────────────────────────────────────────────────────────────────────────

export const INTERVENTI_SEED = [
  { tipo: 'Recupero edilizio', annoSpesa: 2017, spesa: 35175, rate: 10 },
  { tipo: 'Recupero edilizio', annoSpesa: 2018, spesa: 2015,  rate: 10 },
  { tipo: 'Recupero edilizio', annoSpesa: 2019, spesa: 196,   rate: 10 },
  { tipo: 'Recupero edilizio', annoSpesa: 2020, spesa: 117,   rate: 10 },
  { tipo: 'Recupero edilizio', annoSpesa: 2022, spesa: 156,   rate: 10 },
  { tipo: 'Recupero edilizio', annoSpesa: 2024, spesa: 72,    rate: 10 },
  { tipo: 'Recupero edilizio', annoSpesa: 2025, spesa: 117,   rate: 10 },
  { tipo: 'Bonus arredo',      annoSpesa: 2018, rataAnnua: 500, rate: 10 },
];

// tests/unit.mjs — logica pura, niente browser. Si esegue con: node tests/unit.mjs
//
// Il primo test e' quello che costa piu' caro quando salta: se APP_VERSION e
// CACHE_VERSION non combaciano, i telefoni continuano a servire il codice vecchio
// dalla cache e sembra che il rilascio non sia mai avvenuto.

import { readFileSync, readdirSync } from 'node:fs';
import { APP_VERSION } from '../js/core/version.js';
import { toISO, toAnnomese } from '../js/core/utils.js';
import {
  dichiarazioni, verificaIdentita, irpefPerScaglioni, scaglioniDi,
  plafondPrimaOccupazione, detrazionePluriennale, detrazionePluriennaleCalcolata, creditiInMaturazione,
  plafondOrdinarioDi, plafondAnno, anniPlafond,
} from '../js/core/dichiarazioni.js';
import { certificatoDi } from '../js/core/fiscoUfficiale.js';
import { recordFiscoSeed, pianoSeedFisco } from '../js/core/seedFisco.js';
import { recordFisco, dividiFisco, righeFisco, fiscoDaRighe } from '../js/core/fiscoDati.js';
import { pianoSeed } from '../js/core/seedStipendi.js';
import { state } from '../js/core/store.js';
import { round2 } from '../js/core/utils.js';
import { bilancioAnnuale, TAG_UNA_TANTUM } from '../js/services/bilancioService.js';
import { deduzioniAnno, detrazioniAnnuali, attesoAnno } from '../js/services/fiscoService.js';
import { pianoMigrazione, versato, versatoConto, risolviStrumento, risultatiRealizzati } from '../js/services/strumentiService.js';
import { naturaDi, aggregaNatura, vociTra } from '../js/services/naturaService.js';
import { quotaDesideriSuEntrate, bilancioAnnuale as bilAnn } from '../js/services/bilancioService.js';
import { calcolaPiano } from '../js/services/prestitiService.js';

let falliti = 0, passati = 0;
const ok = (nome, cond, extra = '') => {
  if (cond) { passati++; console.log(`  ok   ${nome}`); }
  else { falliti++; console.log(`  FAIL ${nome}${extra ? ' — ' + extra : ''}`); }
};
const vicino = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;

// Dalla 3.65 i dati fiscali vivono nello store 'fisco': qui si caricano in state come
// farebbe refreshAll() dopo il primo seed.
state.fisco = dividiFisco(recordFiscoSeed());
const DICHIARAZIONI = dichiarazioni();

console.log('\nversioni');
{
  const sw = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');
  const m = sw.match(/CACHE_VERSION\s*=\s*'finanze-v([\d.]+?)\.0'/);
  ok('APP_VERSION e CACHE_VERSION combaciano', m && m[1] === APP_VERSION,
    `app ${APP_VERSION} vs cache ${m ? m[1] : '?'}`);
  ok('dichiarazioni.js e' + ' nella cache del service worker', sw.includes('./js/core/dichiarazioni.js'));
}

console.log('\n730 — identita' + ' contabili');
{
  ok('dieci anni d\'imposta', DICHIARAZIONI.length === 10, `trovati ${DICHIARAZIONI.length}`);
  ok('anni consecutivi 2016-2025',
    DICHIARAZIONI.every((d, i) => d.anno === 2016 + i));
  ok('ogni dichiarazione e\' presentata l\'anno dopo',
    DICHIARAZIONI.every(d => d.presentata === d.anno + 1));
  for (const v of verificaIdentita()) {
    ok(`${v.anno}: lorda - detrazioni = netta`, v.scartoNetta === 0, `scarto ${v.scartoNetta}`);
    ok(`${v.anno}: ritenute - netta = -differenza`, v.scartoDifferenza === 0, `scarto ${v.scartoDifferenza}`);
    ok(`${v.anno}: lorda coerente con gli scaglioni`, vicino(v.scartoScaglioni, 0),
      `scarto ${v.scartoScaglioni}`);
  }
}

console.log('\nscaglioni storici');
{
  // Tre regimi diversi. La regressione da evitare e' usare quelli del 2022 per il 2021:
  // sull'imponibile 2021 fa 586 EUR di differenza.
  ok('2021 ha cinque scaglioni', scaglioniDi(2021).length === 5);
  ok('2022 ne ha quattro', scaglioniDi(2022).length === 4);
  ok('2024 ne ha tre', scaglioniDi(2024).length === 3);
  ok('2021: 27% sul secondo scaglione', scaglioniDi(2021)[1][1] === 0.27);
  ok('20.000 nel 2021 = 4.800', vicino(irpefPerScaglioni(20000, 2021), 4800, 0.01));
  ok('20.000 nel 2024 = 4.600', vicino(irpefPerScaglioni(20000, 2024), 4600, 0.01));
  ok('gli scaglioni 2021 non sono quelli del 2022',
    irpefPerScaglioni(38869, 2021) !== irpefPerScaglioni(38869, 2022));
}

console.log('\nplafond previdenza complementare');
{
  const p = plafondPrimaOccupazione(2025);
  ok('cinque anni di riferimento', p.primiCinqueAnni.length === 5);
  ok('residuo positivo e sotto il massimo teorico', p.residuo > 0 && p.residuo <= 25822.85);
  ok('incremento annuo mai oltre 2.582,29', p.incrementoAnnuo <= 2582.29);
  ok('tetto annuo = ordinario + incremento',
    vicino(p.tettoAnnuo, p.ordinario + p.incrementoAnnuo, 0.01));
  ok('finestra chiusa al 25esimo anno di adesione', p.scadenza === 2040);

  // Il tetto ORDINARIO non e' una costante: la legge di bilancio 2026 lo ha portato da
  // 5.164,57 a 5.300. Trattarlo come fisso avrebbe falsato ogni percentuale dal 2026.
  ok('tetto ordinario 2025 = 5.164,57', plafondOrdinarioDi(2025) === 5164.57);
  ok('tetto ordinario 2026 = 5.300', plafondOrdinarioDi(2026) === 5300);
  ok('tetto con recupero 2026 = 7.882,29',
    vicino(plafondPrimaOccupazione(2026).tettoAnnuo, 7882.29, 0.01),
    `${plafondPrimaOccupazione(2026).tettoAnnuo}`);
  ok('il plafond arretrato non cambia con l\'anno: guarda il 2016-2020',
    plafondPrimaOccupazione(2026).residuo === plafondPrimaOccupazione(2025).residuo);

  // riga della barra: l'anno in corso non ha ancora un 730 ma ha comunque un tetto
  const r26 = plafondAnno(2026);
  ok('2026 non e\' ancora dichiarato', r26.dichiarato === false && r26.dedotto === 0);
  ok('ma il tetto del 2026 c\'e\'', r26.tetto === 5300 && vicino(r26.tettoConRecupero, 7882.29, 0.01));
  const r25 = plafondAnno(2025);
  ok('2025 dichiarato, quota calcolata sul tetto del suo anno',
    r25.dichiarato === true && r25.quota === Math.round(r25.dedotto / 5164.57 * 100), `${r25.quota}%`);
  ok('gli anni navigabili comprendono quello in corso',
    anniPlafond().includes(new Date().getFullYear()));
}

console.log('\ndetrazioni pluriennali');
{
  // Sugli anni dichiarati deve rispondere il 730, non la ricostruzione.
  for (const d of DICHIARAZIONI.filter(x => x.anno >= 2019)) {
    ok(`${d.anno}: detrazione pluriennale presa dal 730`,
      detrazionePluriennale(d.anno) === d.detr.recupero + d.detr.arredo);
  }
  // Sull'ultimo anno, da cui la tabella delle rate e' stata letta, le due strade
  // devono convergere: se non lo fanno, la tabella degli interventi e' incompleta.
  const ultimo = DICHIARAZIONI[DICHIARAZIONI.length - 1];
  ok(`${ultimo.anno}: rate ricostruite = detrazioni del 730`,
    vicino(detrazionePluriennaleCalcolata(ultimo.anno), ultimo.detr.recupero + ultimo.detr.arredo, 3),
    `calcolato ${detrazionePluriennaleCalcolata(ultimo.anno)} vs 730 ${ultimo.detr.recupero + ultimo.detr.arredo}`);
  const c = creditiInMaturazione(2026);
  ok('il calendario futuro parte dal 2026', c.righe[0].anno === 2026);
  ok('gli importi futuri sono decrescenti',
    c.righe.every((r, i) => i === 0 || r.tot <= c.righe[i - 1].tot));
  ok('residuo totale coerente con la somma delle righe',
    vicino(c.residuoTotale, c.righe.reduce((s, r) => s + r.tot, 0), 0.01));
}

console.log('\nincrocio 730 / dato certificato dal datore');
{
  // L'imponibile del 730 deve ritrovarsi nei dati di busta o CU, a meno degli oneri
  // deducibili e degli altri redditi che il datore non vede.
  for (const d of DICHIARAZIONI.filter(x => x.anno >= 2017)) {
    const c = certificatoDi(d.anno);
    if (!c) continue;
    const atteso = c.imponibile + (d.altriRedditi || 0) - (d.oneriDeducibili || 0);
    ok(`${d.anno}: imponibile 730 spiegato dal certificato`, vicino(atteso, d.imponibile, 1.5),
      `certificato ${c.imponibile} + altri ${d.altriRedditi} - oneri ${d.oneriDeducibili} = ${atteso.toFixed(2)} vs 730 ${d.imponibile}`);
  }
  const c25 = certificatoDi(2025);
  ok('la riga 2025 e\' marcata da verificare', c25.daVerificare.length === 1);
}

console.log('\ndate: ora locale, non UTC');
{
  // La radice di tre bug diversi: toISOString() converte in UTC e in Italia la
  // mezzanotte locale cade nel giorno prima. Il primo del mese diventava l'ultimo del
  // mese precedente (rate del mutuo nel mese sbagliato, sparkline sfalsata di un mese),
  // e una data inserita all'una di notte tornava indietro di un giorno.
  const primoOttobre = new Date(2026, 9, 1);
  ok('toISO tiene il giorno locale sul primo del mese', toISO(primoOttobre) === '2026-10-01',
    `ottenuto ${toISO(primoOttobre)}`);
  ok('toISO non e\' toISOString', toISO(primoOttobre) !== primoOttobre.toISOString().slice(0, 10)
    || primoOttobre.getTimezoneOffset() >= 0);
  ok('toAnnomese resta nel mese giusto', toAnnomese(primoOttobre) === '2026-10',
    `ottenuto ${toAnnomese(primoOttobre)}`);
  const meta = new Date(2026, 9, 15, 0, 30);
  ok('toISO regge la mezzanotte e mezza', toISO(meta) === '2026-10-15', `ottenuto ${toISO(meta)}`);

  // Guardia di regressione: nessun sorgente deve tornare a fabbricare date con
  // toISOString().slice(). I timestamp interi (marcatempo) restano leciti.
  const dir = new URL('../js/', import.meta.url);
  const colpevoli = [];
  const scorri = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const u = new URL(e.name + (e.isDirectory() ? '/' : ''), d);
      if (e.isDirectory()) scorri(u);
      else if (e.name.endsWith('.js')) {
        const txt = readFileSync(u, 'utf8');
        if (/toISOString\(\)\.slice/.test(txt)) colpevoli.push(e.name);
      }
    }
  };
  scorri(dir);
  ok('nessun toISOString().slice() nei sorgenti', colpevoli.length === 0, colpevoli.join(', '));
}

console.log('\nbilancio: entrate, uscite, quel che resta');
{
  // Lo stato e' un oggetto esportato e mutabile: si puo' riempire a mano senza
  // IndexedDB e provare la logica pura del servizio.
  state.conti = [
    { nome: 'Conto', tipo: 'liquidita' },
    { nome: 'ETF', tipo: 'investimenti' },
  ];
  state._idxContoByNome = Object.fromEntries(state.conti.map(c => [c.nome, c]));
  state.stipendi = [{ anno: 2024, mese: 1, netto: 20000, addebiti_netti: 0 }];
  state.movimenti = [
    { id: 'e1', data: '2024-03-10', tipo: 'entrata', cat: 'Stipendio', imp: 20000, tag: [] },
    { id: 'e2', data: '2024-07-01', tipo: 'entrata', cat: 'Vendite', imp: 10000, tag: [TAG_UNA_TANTUM], desc: 'Vendita auto' },
    { id: 's1', data: '2024-04-10', tipo: 'spesa', imp: 12000, tag: [] },
    { id: 's2', data: '2024-07-02', tipo: 'spesa', imp: 8000, tag: [TAG_UNA_TANTUM], desc: 'Saldo auto' },
    { id: 't1', data: '2024-05-10', tipo: 'trasferimento', contoDest: 'ETF', imp: 5000, tag: [] },
    { id: 't2', data: '2024-05-11', tipo: 'trasferimento', contoDest: 'Conto', imp: 999, tag: [] },
  ];
  const [r] = bilancioAnnuale().filter(x => x.anno === '2024');
  ok('entrate sommate dai movimenti', r.entrate === 30000, `${r.entrate}`);
  ok('speso sommato dai movimenti', r.speso === 20000, `${r.speso}`);
  ok('accantonato solo verso conti risparmio/investimenti', r.accantonato === 5000, `${r.accantonato}`);
  ok('rimasto = entrate - speso - accantonato', r.rimasto === 5000, `${r.rimasto}`);
  ok('risparmiato = entrate - speso', r.risparmiato === r.entrate - r.speso, `${r.risparmiato}`);
  ok('tasso = risparmiato / entrate', Math.round(r.tasso) === 33, `${r.tasso}`);
  // tolte le una tantum da entrambi i lati: 20.000 dentro, 12.000 fuori -> 40%
  ok('tasso ordinario esclude le una tantum dai due lati',
    Math.round(r.tassoOrdinario) === 40, `${r.tassoOrdinario}`);
  ok('le una tantum sono elencate', r.straordinari.length === 2);
  ok('scarto con le buste calcolato', r.scartoBuste === 0, `${r.scartoBuste}`);
  ok('anno non in rosso', r.inRosso === false);

  // stessa scena ma con un accantonamento superiore a quel che avanza
  state.movimenti.push({ id: 't3', data: '2024-06-01', tipo: 'trasferimento', contoDest: 'ETF', imp: 9000, tag: [] });
  const [r2] = bilancioAnnuale().filter(x => x.anno === '2024');
  ok('accantonare oltre l\'avanzo mette l\'anno in rosso', r2.inRosso === true, `rimasto ${r2.rimasto}`);
  ok('ma il tasso di risparmio non cambia', Math.round(r2.tasso) === 33, `${r2.tasso}`);

  // ── la rata del mutuo si divide: il capitale non e' spesa ──
  state.mutuo = { importo_iniziale: 80000, tasso: 2, durata_mesi: 180, rata: 514.81,
    data_inizio: '2018-03-31', giorno_addebito: 28, macro: 'Casa', cat: 'Affitto/Mutuo', sub: 'Rata Mutuo' };
  state.eventiMutuo = [];
  state.finanziamenti = [];
  const senzaMutuo = bilancioAnnuale().find(x => x.anno === '2024');
  state.movimenti.push(...Array.from({ length: 12 }, (_, i) => ({
    id: 'mut' + i, data: `2024-${String(i + 1).padStart(2, '0')}-28`, tipo: 'spesa',
    macro: 'Casa', cat: 'Affitto/Mutuo', sub: 'Rata Mutuo', imp: 514.81, tag: [],
  })));
  const conMutuo = bilancioAnnuale().find(x => x.anno === '2024');
  const rate = round2(514.81 * 12);
  ok('le rate del mutuo sono riconosciute', conMutuo.rateDebito === rate, `${conMutuo.rateDebito}`);
  ok('capitale + interessi = rate registrate',
    round2(conMutuo.capitaleDebito + conMutuo.interessiDebito) === rate,
    `${conMutuo.capitaleDebito} + ${conMutuo.interessiDebito}`);
  ok('nel 2024 il capitale e\' la parte grossa della rata',
    conMutuo.capitaleDebito / rate > 0.8, `${(conMutuo.capitaleDebito / rate * 100).toFixed(1)}%`);
  ok('tutte e dodici le rate del 2024 sono abbinate', conMutuo.rateMancanti === 0,
    `mancanti ${conMutuo.rateMancanti}`);
  ok('il capitale NON finisce fra le spese',
    round2(conMutuo.speso - senzaMutuo.speso) === conMutuo.interessiDebito,
    `speso cresciuto di ${round2(conMutuo.speso - senzaMutuo.speso)}, interessi ${conMutuo.interessiDebito}`);
  ok('la cassa pero\' e\' uscita davvero: rimasto scende di tutta la rata',
    round2(senzaMutuo.rimasto - conMutuo.rimasto) === rate,
    `${round2(senzaMutuo.rimasto - conMutuo.rimasto)}`);
  ok('l\'identita\' torna: entrate = speso + capitale + accantonato + rimasto',
    round2(conMutuo.speso + conMutuo.capitaleDebito + conMutuo.accantonato + conMutuo.rimasto) === conMutuo.entrate,
    `${conMutuo.speso} + ${conMutuo.capitaleDebito} + ${conMutuo.accantonato} + ${conMutuo.rimasto} vs ${conMutuo.entrate}`);
  // Il paragone giusto NON e' con l'anno senza mutuo — un mutuo aggiunge un costo vero
  // (gli interessi) e il tasso infatti scende un po'. E' con il trattamento ingenuo, che
  // considera spesa tutta la rata: li' il tasso crollerebbe di oltre il triplo.
  const tassoIngenuo = round2((conMutuo.entrate - (conMutuo.speso + rate - conMutuo.interessiDebito)) / conMutuo.entrate * 100);
  ok('il capitale non deprime il tasso come farebbe la rata intera',
    conMutuo.tasso > tassoIngenuo + 15,
    `con lo split ${conMutuo.tasso}% contro ${tassoIngenuo}% contando tutta la rata`);
  ok('solo gli interessi erodono il tasso',
    vicino(senzaMutuo.tasso - conMutuo.tasso, conMutuo.interessiDebito / conMutuo.entrate * 100, 0.02),
    `${senzaMutuo.tasso}% -> ${conMutuo.tasso}%`);
  // ── una rata che nel registro non c'e' va dichiarata, non spalmata ──
  state.movimenti = state.movimenti.filter(m => m.id !== 'mut5');   // via giugno
  const buco = bilancioAnnuale().find(x => x.anno === '2024');
  ok('la rata mancante viene contata', buco.rateMancanti === 1, `${buco.rateMancanti}`);
  ok('il capitale scende di una rata sola',
    buco.capitaleDebito < conMutuo.capitaleDebito && buco.capitaleDebito > conMutuo.capitaleDebito * 0.9,
    `${conMutuo.capitaleDebito} -> ${buco.capitaleDebito}`);
  ok('e l\'identita\' regge lo stesso',
    round2(buco.speso + buco.capitaleDebito + buco.accantonato + buco.rimasto) === buco.entrate);

  // ── i finanziamenti NON si dividono: un elettrodomestico si consuma ──
  state.movimenti = state.movimenti.filter(m => !m.id.startsWith('mut'));
  state.finanziamenti = [{ importo_iniziale: 972, tasso: 0, durata_mesi: 20, rata: 48.59,
    data_inizio: '2024-05-05', giorno_addebito: 5, macro: 'Casa', cat: 'Finanziamenti', sub: 'Elettrodomestico' }];
  state.movimenti.push({ id: 'fin1', data: '2024-05-05', tipo: 'spesa',
    macro: 'Casa', cat: 'Finanziamenti', sub: 'Elettrodomestico', imp: 48.59, tag: [] });
  const conFin = bilancioAnnuale().find(x => x.anno === '2024');
  ok('la rata del finanziamento resta spesa intera', conFin.capitaleDebito === 0, `${conFin.capitaleDebito}`);
  state.movimenti = state.movimenti.filter(m => m.id !== 'fin1');
  state.finanziamenti = [];
  state.mutuo = null;

}

console.log('\nseed buste paga: la correzione a mano vince sul seed');
{
  // Il seed delle buste e' autoritativo per scelta, ma una busta corretta a mano no:
  // chi l'ha corretta ha guardato il cedolino. Fino alla 3.35 la busta modificata
  // teneva l'id del seed, rientrava nel confronto, l'impronta non tornava mai e a ogni
  // avvio veniva riscritta. Questi controlli stanno di guardia proprio li'.
  const SEED = [
    { id: 'a', anno: 2024, mese: 1, datore: 'X', netto: 100, lordo: 200, cometa_azienda: 0 },
    { id: 'b', anno: 2024, mese: 2, datore: 'X', netto: 110, lordo: 210, cometa_azienda: 0 },
  ];

  const uguale = pianoSeed(SEED.map(b => ({ ...b })), SEED);
  ok('database identico al seed: non si tocca niente', uguale.allineato === true);

  // una busta corretta a mano, con importi diversi
  const conManuale = [
    { ...SEED[0], netto: 999, manuale: true },
    { ...SEED[1] },
  ];
  const pm = pianoSeed(conManuale, SEED);
  ok('con una busta manuale il seed resta allineato', pm.allineato === true,
    `allineato=${pm.allineato}`);
  ok('la busta manuale non viene riscritta',
    !pm.daSeminare.some(b => b.id === 'a'), pm.daSeminare.map(b => b.id).join(','));
  ok('la busta manuale non viene cancellata',
    !pm.obsoleti.some(b => b.id === 'a'));

  // una busta di seed davvero mancante: li' il riallineamento deve scattare
  const mancante = pianoSeed([{ ...SEED[0] }], SEED);
  ok('se manca una busta di seed, si risemina', mancante.allineato === false);
  ok('e si riscrivono entrambe', mancante.daSeminare.length === 2);

  // residuo di un seed vecchio (stesso periodo, id diverso, non manuale)
  const conResiduo = pianoSeed(
    [...SEED.map(b => ({ ...b })), { id: 'vecchio', anno: 2024, mese: 1, datore: 'X', netto: 1, lordo: 1 }],
    SEED);
  ok('un residuo di seed vecchio viene rimosso',
    conResiduo.obsoleti.length === 1 && conResiduo.obsoleti[0].id === 'vecchio',
    conResiduo.obsoleti.map(b => b.id).join(','));

  // busta aggiunta dall'utente su un periodo che il seed non copre
  const conAggiunta = pianoSeed(
    [...SEED.map(b => ({ ...b })), { id: 'c', anno: 2024, mese: 3, datore: 'Y', netto: 50, lordo: 60, manuale: true }],
    SEED);
  ok('una busta aggiunta a mano non fa riseminare', conAggiunta.allineato === true);
  ok('e non viene rimossa', conAggiunta.obsoleti.length === 0);
}

console.log('\nsezione fisco: deduzioni e detrazioni');
{
  // DEDUZIONI. Il rigo 13 del 730 e' zero in nove anni su dieci, ma non perche' non ci
  // siano deduzioni: i contributi al fondo li deduce il sostituto in busta, quindi al
  // 730 il reddito arriva gia' al netto. Elencare solo il rigo 13 avrebbe mostrato una
  // riga vuota; qui devono esserci tutte e tre le voci che abbassano l'imponibile.
  const d25 = deduzioniAnno(2025);
  ok('la previdenza complementare e\' fra le deduzioni',
    d25.voci.some(v => v.k === 'previdenza' && v.val === 3174));
  ok('e cosi\' l\'abitazione principale',
    d25.voci.some(v => v.k === 'abitazione' && v.val === 563));
  ok('totale dedotto = somma delle voci', d25.totale === 3737, `${d25.totale}`);
  ok('reddito complessivo - abitazione = imponibile',
    d25.redditoComplessivo - 563 === d25.imponibile);
  ok('aliquota marginale 2025 al 43%', d25.aliquotaMarginale === 43, `${d25.aliquotaMarginale}`);
  ok('il risparmio stimato usa la marginale',
    vicino(d25.risparmioStimato, 3737 * 0.43, 0.01), `${d25.risparmioStimato}`);
  const d23 = deduzioniAnno(2023);
  ok('gli altri oneri deducibili compaiono quando ci sono',
    d23.voci.some(v => v.k === 'altri' && v.val === 45));
  ok('un anno senza dichiarazione non inventa deduzioni', deduzioniAnno(2030) === null);

  // DETRAZIONI. La somma delle voci esposte piu' il resto dichiarato deve sempre
  // ricomporre il totale del prospetto: niente puo' sparire per strada.
  const det = detrazioniAnnuali();
  ok('un anno per ogni dichiarazione', det.length === DICHIARAZIONI.length);
  ok('ordinate dal piu\' recente', det[0].anno > det[det.length - 1].anno);
  for (const x of det) {
    const somma = round2(x.voci.reduce((s2, v) => s2 + v.val, 0) + x.resto);
    ok(`${x.anno}: voci + resto = totale del prospetto`, vicino(somma, x.totale, 0.51),
      `${somma} vs ${x.totale}`);
  }

  // ATTESO. Non un numero calato dall'alto: la somma di rate, ognuna col suo intervento.
  const att = attesoAnno(2026);
  ok('l\'atteso 2026 e\' la somma delle sue voci',
    vicino(att.voci.reduce((s2, v) => s2 + v.importo, 0), att.totale, 0.01));
  ok('ogni voce dice a che rata siamo',
    att.voci.every(v => v.rata >= 1 && v.rata <= v.su));
  ok('il 2026 non e\' ancora dichiarato', att.dichiarato === false);
  ok('lo scalino verso l\'anno dopo e\' dichiarato',
    vicino(att.scalino, att.totale - att.prossimoAnno, 0.01));
}


console.log('\nstrumenti di investimento');
{
  // Conto con saldo dichiarato al 1/7 (3.631) e versamenti che non lo coprono tutto:
  // la differenza diventa una riga iniziale sullo strumento più vecchio, e il versato
  // del conto resta quello che l'utente vedeva prima della migrazione.
  const conti = [
    { id: 'L', nome: 'Banca', tipo: 'liquidita', saldo_iniziale: 1000, data_saldo: '2026-01-01' },
    { id: 'R', nome: 'Broker', tipo: 'investimenti', saldo_iniziale: 3631, data_saldo: '2026-07-01' },
  ];
  const tr = (id, data, imp, sub) => ({ id, data, annomese: data.slice(0, 7), tipo: 'trasferimento', macro: 'Investimenti', cat: 'Azioni/ETF', sub, conto: 'Banca', contoDest: 'Broker', imp });
  const movimenti = [
    tr('a1', '2025-08-15', 1437.5, 'Azioni'),
    tr('p1', '2026-03-26', 1860, 'PAC'),
    tr('p2', '2026-07-01', 86, 'PAC'),      // stesso giorno del saldo: conta DOPO, come l'app
    tr('p3', '2026-09-16', 851.5, 'PAC'),
  ];
  const { strumenti, collegamenti } = pianoMigrazione(conti, movimenti);
  ok('due strumenti, uno per sottocategoria', strumenti.length === 2);
  ok('tutti i trasferimenti collegati', collegamenti.length === 4);
  const az = strumenti.find(s => s.nome === 'Azioni');
  const ini = az.eventi.find(e => e.tipo === 'iniziale');
  ok('riga iniziale sullo strumento più vecchio', !!ini && vicino(ini.v, 333.5, 0.001), ini ? String(ini.v) : 'assente');
  state.conti = conti;
  state.movimenti = movimenti.map(m => ({ ...m, strumentoId: collegamenti.find(k => k.movId === m.id).strumentoId }));
  state.strumenti = strumenti;
  ok('versato del conto invariato dopo la migrazione', vicino(versatoConto(conti[1]), 3631 + 86 + 851.5, 0.001), String(versatoConto(conti[1])));
  ok('risoluzione per chiave storica', risolviStrumento({ tipo: 'trasferimento', contoDest: 'Broker', cat: 'Azioni/ETF', sub: 'PAC' }).nome === 'PAC');
  // spostamento: A perde il versato tolto, B registra l'arrivato, la differenza è realizzata
  const pac = strumenti.find(s => s.nome === 'PAC');
  az.eventi.push({ id: 'e1', tipo: 'sposta-out', data: '2026-10-01', v: -1771, ris: 0, legame: 'L1' });
  pac.eventi.push({ id: 'e2', tipo: 'sposta-in', data: '2026-10-01', v: 1900, ris: 129, legame: 'L1' });
  ok('A svuotato dallo spostamento', vicino(versato(az), 0, 0.001));
  ok('B riceve quanto arrivato', vicino(versato(pac), 1860 + 86 + 851.5 + 1900, 0.001));
  ok('risultato realizzato = riga iniziale + spostamento', vicino(risultatiRealizzati().reduce((a, r) => a + r.ris, 0), 333.5 + 129, 0.001));
}

console.log('\nbisogni e desideri');
{
  state.natura = { 'Casa›Utenze': 'B', 'Casa›Utenze›Abbonamenti TV': 'D', 'Viaggi›Vacanze': 'D' };
  ok('la sottocategoria eredita dalla categoria', naturaDi('Casa', 'Utenze', 'Gas') === 'B');
  ok("l'eccezione vince sulla categoria", naturaDi('Casa', 'Utenze', 'Abbonamenti TV') === 'D');
  ok('senza etichetta: da classificare', naturaDi('Altro', 'Spese Varie', '') === null);
  const sp = (id, data, macro, cat, sub, imp) => ({ id, data, annomese: data.slice(0, 7), tipo: 'spesa', macro, cat, sub, imp });
  state.movimenti = [
    sp('s1', '2026-01-05', 'Casa', 'Utenze', 'Gas', 25), sp('s2', '2026-01-10', 'Casa', 'Utenze', 'Abbonamenti TV', 19),
    sp('s3', '2026-02-01', 'Viaggi', 'Vacanze', 'Volo', 300), sp('s4', '2026-02-02', 'Altro', 'Spese Varie', '', 10),
    { ...sp('t1', '2026-02-03', 'Investimenti', '', '', 500), tipo: 'trasferimento' },
  ];
  const a = aggregaNatura(['2026-01', '2026-02']);
  ok('bisogni per mese', a.B[0] === 25 && a.B[1] === 0);
  ok('desideri per mese (eccezione inclusa)', a.D[0] === 19 && a.D[1] === 300);
  ok('da classificare a parte, trasferimenti esclusi', a.N[1] === 10);
  state.movimenti = []; state.strumenti = []; state.natura = {}; state.conti = [];
}


console.log('\nbilancio diviso per natura e tetto dei desideri');
{
  // Il tetto vive nello store 'natura' con una chiave senza '›': non deve essere
  // scambiato per una categoria, né cambiare la natura di nessuna spesa.
  state.natura = { 'Casa›Utenze': 'B', 'Viaggi›Vacanze': 'D', '__tettoDesideri': 30 };
  const sp = (id, data, macro, cat, imp, tag = []) => ({ id, data, annomese: data.slice(0, 7), tipo: 'spesa', macro, cat, sub: '', imp, tag });
  const en = (id, data, imp, tag = []) => ({ id, data, annomese: data.slice(0, 7), tipo: 'entrata', macro: 'Entrate', cat: 'Stipendio', sub: '', imp, tag });
  state.conti = []; state._idxContoByNome = {}; state.mutuo = null; state.stipendi = [];
  state.movimenti = [
    sp('a', '2025-03-01', 'Casa', 'Utenze', 100), sp('b', '2025-03-02', 'Viaggi', 'Vacanze', 300),
    en('c', '2025-03-27', 2000), en('d', '2025-06-10', 10000, ['una tantum']),
  ];
  const v = vociTra('2025-01-01', '2025-12-31');
  ok('la chiave del tetto non è una categoria', v.B === 100 && v.D === 300 && v.N === 0);
  const q = quotaDesideriSuEntrate('2025-01-01', '2025-12-31');
  ok('il tetto si misura sulle entrate SENZA una tantum', q.entrate === 2000 && vicino(q.pct, 15, 0.001), `${q.entrate} ${q.pct}`);
  state.movimenti = []; state.natura = {};
}


console.log('\nbilancio: rate non ancora scadute e riscontro stipendi');
{
  // Il Bilancio del 2026 segnalava "2 rate mancanti": erano novembre e dicembre,
  // non ancora scadute. Una rata futura non manca.
  const anno = new Date().getFullYear();
  const mutuo = { importo_iniziale: 20000, tasso: 2, durata_mesi: 36, rata: 573, data_inizio: `${anno}-01-28`, giorno_addebito: 28, quota_utente: 100, macro: 'Casa', cat: 'Affitto/Mutuo', sub: 'Rata Mutuo' };
  const oggi = toISO(new Date());
  const pagate = calcolaPiano(mutuo).filter(r => r.data <= oggi);
  state.mutuo = mutuo; state.eventiMutuo = []; state.natura = {}; state.conti = []; state._idxContoByNome = {};
  state.movimenti = pagate.map((r, i) => ({ id: 'r' + i, data: r.data, annomese: r.data.slice(0, 7), tipo: 'spesa', macro: 'Casa', cat: 'Affitto/Mutuo', sub: 'Rata Mutuo', imp: 573, tag: [] }));
  state.stipendi = [];
  const rr = bilAnn().find(x => x.anno === String(anno));
  ok('nessuna rata mancante se mancano solo quelle future', rr && rr.rateMancanti === 0, rr ? String(rr.rateMancanti) : 'anno assente');

  // Buoni pasto e welfare stanno sotto Stipendio ma non nel netto del cedolino:
  // contarli faceva comparire 2.624 € di scarto inesistente. Il confronto è per mese.
  const en = (id, data, sub, imp) => ({ id, data, annomese: data.slice(0, 7), tipo: 'entrata', macro: 'Entrate', cat: 'Stipendio', sub, imp, tag: [] });
  state.mutuo = null;
  state.movimenti = [
    en('s1', '2025-03-31', 'Busta Paga', 2000), en('b1', '2025-03-12', 'Buoni Pasto', 120), en('w1', '2025-03-25', 'Welfare', 250),
    en('s2', '2025-04-30', 'Busta Paga', 1900),
  ];
  state.stipendi = [
    { anno: 2025, mese: 3, netto: 1795, addebiti_netti: 206 },
    { anno: 2025, mese: 4, netto: 1970, addebiti_netti: 206 },
  ];
  const r25 = bilAnn().find(x => x.anno === '2025');
  ok('buoni pasto e welfare fuori dal riscontro', r25.stipendiRegistrati === 3900 && r25.extraStipendio === 370);
  ok('marzo torna, aprile no (−276 €)', r25.riscontroFuori.length === 1 && r25.riscontroFuori[0].mesi.join() === '2025-04' && r25.riscontroFuori[0].scarto === -276,
    JSON.stringify(r25.riscontroFuori));
  // Stipendio di maggio accreditato a giugno: due scarti opposti che si compensano
  // non sono un errore, è uno sfasamento.
  state.movimenti = [en('m1', '2025-06-02', 'Busta Paga', 2000), en('m2', '2025-06-30', 'Busta Paga', 2000)];
  state.stipendi = [{ anno: 2025, mese: 5, netto: 2000, addebiti_netti: 0 }, { anno: 2025, mese: 6, netto: 2000, addebiti_netti: 0 }];
  ok('accredito slittato al mese dopo: nessuna segnalazione', bilAnn().find(x => x.anno === '2025').riscontroFuori.length === 0);
  state.movimenti = []; state.stipendi = [];
}

console.log('\nbusta paga da PDF: imponibili e IRPEF (3.41)');
{
  // Righe vere della busta Schneider di agosto 2026. Prima il parser non leggeva
  // imponibili e IRPEF lorda: le buste caricate da PDF restavano senza, e il form non
  // permetteva nemmeno di scriverli a mano.
  const { parseBusta } = await import('../js/services/pdfBustaPaga.js');
  const testo = [
    'Agosto 2026',
    '* Z00000 Contributo IVS 4.179,00 % 9,19000 384,05',
    '* Z00071 Contributo CIGS 4.179,00 % 0,30000 12,53',
    'F02000 Imponibile IRPEF 3.615,09',
    'F02010 IRPEF lorda 1.034,49',
    'F03020 Ritenute IRPEF 1.034,49',
    'Imp. INPS', '40.295,00', 'Imp. IRPEF', '34.809,53',
  ].join('\n');
  const r = parseBusta(testo);
  ok('imponibile INPS = base del contributo IVS', r.imponibile_inps === 4179);
  ok('imponibile IRPEF del mese (non il progressivo annuo)', r.imponibile_irpef === 3615.09);
  ok('IRPEF lorda letta', r.irpef_lorda === 1034.49);
  ok('contributi INPS = IVS + CIGS', r.contributi_inps === 396.58);
  ok('nessuna detrazione inventata se la voce non c\'è', r.detrazioni == null);
  const dic = parseBusta('Dicembre 2025\nF03300 Premi/altre somme detassati 1.356,07\nF03310 Imposta sost.premi/altSomme 67,80\nOneriDed Imponibile IRPEF lorda Detrazioni IRPEF trattenuta');
  ok('premi detassati e imposta sostitutiva letti', dic.premi_detassati === 1356.07 && dic.imposta_sostitutiva === 67.8);
  ok('la riga di intestazione senza importi non dà valori', dic.imponibile_irpef == null && dic.irpef_lorda == null);
}

console.log('\nCometa: buste = 730, anno per anno (3.42)');
{
  // La quota deducibile di ogni cedolino è quota tua + quota datore. Nel 2022-2025 le
  // buste in app erano più basse del 730 (fino a 90 €/anno): mancavano le quote datore
  // della busta AGG di dicembre e le quote welfare versate a Cometa.
  const { STIPENDI_SEED } = await import('../js/core/stipendiSeedData.js');
  for (const d of DICHIARAZIONI.filter(x => x.anno >= 2017)) {
    const buste = STIPENDI_SEED.filter(s => s.anno === d.anno)
      .reduce((x, s) => x + (s.cometa_dipendente || 0) + (s.cometa_azienda || 0), 0);
    const dich = (d.cometaOrdinario || 0) + (d.cometaPrimaOccupazione || 0);
    ok(`${d.anno}: buste ${buste.toFixed(2)} = 730 ${dich} (all'euro)`, Math.abs(buste - dich) < 0.5);
  }
  // anno senza 730: il dedotto viene dalle buste
  const { plafondFondo } = await import('../js/services/stipendiService.js');
  const anno = Math.max(...DICHIARAZIONI.map(x => x.anno)) + 1;
  state.stipendi = [{ anno, mese: 1, cometa_dipendente: 160, cometa_azienda: 60 }, { anno, mese: 2, cometa_dipendente: 160, cometa_azienda: 60 }];
  const r = plafondFondo(anno).riga;
  ok('anno non dichiarato: dedotto dalle buste', r.fonte === 'buste' && r.dedotto === 440 && r.nBuste === 2);
  ok('anno dichiarato: dedotto dal 730', plafondFondo(2025).riga.fonte === 'cu');
  state.stipendi = [];
}

console.log('\nservice worker: nuovi file in cache');
{
  const sw = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');
  for (const f of ['strumentiService.js', 'naturaService.js', 'operazioniInvestimento.js', 'bisogni.js']) ok(`${f} in cache`, sw.includes(f));
}

console.log('\nbollette precaricate: seed per impronta');
{
  const { BOLLETTE_SEED } = await import('../js/core/bolletteSeedData.js');
  const { pianoSeedBollette, improntaBollette, cancellateIniziali } = await import('../js/core/seedBollette.js');
  const { componiBolletta } = await import('../js/services/energiaService.js');
  const copia = () => BOLLETTE_SEED.map(b => ({ ...b }));
  const campione = BOLLETTE_SEED.find(b => b.canone != null);

  ok('database vuoto: si scrivono tutte le bollette',
    pianoSeedBollette([], BOLLETTE_SEED).daScrivere.length === BOLLETTE_SEED.length);
  ok('database uguale al seed: niente da scrivere', pianoSeedBollette(copia(), BOLLETTE_SEED).allineato);

  // correzione ai dati del seed: prima della 3.44 non arrivava (flag gia' acceso)
  const seedCorretto = copia(); seedCorretto[3] = { ...seedCorretto[3], oneri: (seedCorretto[3].oneri || 0) + 1 };
  const p1 = pianoSeedBollette(copia(), seedCorretto);
  ok('una correzione al seed arriva sul telefono', p1.daScrivere.length === 1 && p1.daScrivere[0].id === seedCorretto[3].id,
    `scritte ${p1.daScrivere.length}`);
  ok("l'impronta cambia con un solo campo", improntaBollette(seedCorretto) !== improntaBollette(BOLLETTE_SEED));
  const invertita = BOLLETTE_SEED.map(b => Object.fromEntries(Object.entries(b).reverse()));
  ok("l'impronta non dipende dall'ordine delle chiavi", improntaBollette(invertita) === improntaBollette(BOLLETTE_SEED));

  // regressione: la bolletta campione corretta a mano col canone svuotato faceva
  // riscrivere tutte le 50 bollette a ogni avvio, correzione compresa
  const conModifica = copia().map(b => b.id === campione.id ? { ...b, canone: null, totale: 1, origine: 'manuale' } : b);
  const p2 = pianoSeedBollette(conModifica, BOLLETTE_SEED);
  ok('una bolletta corretta a mano non viene riscritta', p2.allineato && !p2.daScrivere.some(b => b.id === campione.id));
  ok('...anche se e\' la campione col canone svuotato', p2.nManuali === 1);

  const senzaUna = copia().filter(b => b.id !== BOLLETTE_SEED[0].id);
  ok('una bolletta cancellata dall\'utente non ricompare',
    pianoSeedBollette(senzaUna, BOLLETTE_SEED, [BOLLETTE_SEED[0].id]).allineato);
  ok('senza la lista delle cancellate invece tornerebbe',
    pianoSeedBollette(senzaUna, BOLLETTE_SEED, []).daScrivere.length === 1);

  // backup vecchio ripristinato: bollette senza canone (dati v1), non manuali
  const v1 = copia().map(b => { const { canone, bonus, altri, ...resto } = b; return resto; });
  ok('bollette vecchie da un backup ripristinato vengono riallineate',
    pianoSeedBollette(v1, BOLLETTE_SEED).daScrivere.length === BOLLETTE_SEED.length);

  ok('passaggio dalla 3.43: le bollette del seed gia\' cancellate restano cancellate',
    JSON.stringify(cancellateIniziali(senzaUna, BOLLETTE_SEED, true)) === JSON.stringify([BOLLETTE_SEED[0].id]));
  ok('primo avvio assoluto: nessuna cancellata', cancellateIniziali([], BOLLETTE_SEED, false).length === 0);

  // regressione: modificare una bolletta precaricata azzerava bonus e nota
  const conBonus = BOLLETTE_SEED.find(b => b.bonus != null && b.note);
  const mod = componiBolletta({ ...conBonus, bonus: conBonus.bonus, note: conBonus.note }, conBonus.id);
  ok('la modifica conserva il bonus', mod.bonus === conBonus.bonus, `${mod.bonus} vs ${conBonus.bonus}`);
  ok('la modifica conserva la nota', mod.note === conBonus.note);
  ok('la modifica marca la bolletta come manuale', mod.origine === 'manuale' && mod.id === conBonus.id);
}

console.log('\nritmo del mese (grafico della pagina Spese)');
{
  const { ritmoMese, giornoDentro, giorniDelMese, cumulatoMese } = await import('../js/services/ritmoService.js');
  const { baselineSpeseMensile } = await import('../js/services/movimentiService.js');
  // 12 mesi chiusi tutti uguali: mutuo da 1.000 il giorno 1, poi 20 al giorno
  const movs = [];
  const spesa = (data, imp, macro = 'Casa') => movs.push({ id: 'r' + movs.length, data, annomese: data.slice(0, 7), tipo: 'spesa', macro, imp, tag: [] });
  for (let i = 0; i < 12; i++) {
    const d = new Date(2025, 5 + i, 1), am = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    spesa(`${am}-01`, 1000);
    for (let g = 2; g <= giorniDelMese(am); g++) spesa(`${am}-${String(g).padStart(2, '0')}`, 20, 'Spesa');
  }
  // giugno 2026 fino al 10: mutuo + 20 al giorno, piu' una spesa gia' inserita per il 25
  spesa('2026-06-01', 1000);
  for (let g = 2; g <= 10; g++) spesa(`2026-06-${String(g).padStart(2, '0')}`, 20, 'Spesa');
  spesa('2026-06-25', 200, 'Svago');
  state.movimenti = movs;
  state._idxMovByMese = {};
  for (const m of movs) (state._idxMovByMese[m.annomese] ??= []).push(m);

  const r = ritmoMese('2026-06', '2026-06-10');
  ok('dodici mesi di riferimento', r.nMesiRif === 12, `${r.nMesiRif}`);
  ok('a fine mese il tipico coincide col mese tipico del riquadro', r.tipicoFine === baselineSpeseMensile('2026-06'),
    `${r.tipicoFine} vs ${baselineSpeseMensile('2026-06')}`);
  // il motivo di tutto: col mutuo il giorno 1, il mese tipico e' gia' alto il giorno 2.
  // La vecchia quota lineare (mese tipico x 2/30) diceva ~110 EUR e faceva sembrare
  // ogni inizio mese uno sforamento.
  ok('il giorno 2 il tipico comprende gia\' il mutuo', ritmoMese('2026-06', '2026-06-02').tipicoAOggi >= 1000);
  ok('il mese in corso si ferma a oggi (non e\' disegnato come concluso)', r.cumulato.length === 10 && !r.chiuso);
  const totaleGiugno = movs.filter(m => m.annomese === '2026-06').reduce((s, m) => s + m.imp, 0);
  ok('le spese con data futura contano a oggi: stesso totale del riquadro', r.speso === totaleGiugno, `${r.speso} vs ${totaleGiugno}`);
  ok('proiezione = speso + quello che di solito resta da spendere',
    vicino(r.proiezione, r.speso + r.tipicoFine - r.tipicoAOggi, 0.01), `${r.proiezione}`);
  ok('la fascia contiene il tipico', r.tipico.every((v, i) => r.p25[i] <= v && v <= r.p75[i]));
  ok('il mese precedente e\' disponibile per il confronto', Array.isArray(r.precedente) && r.precedente.length === r.giorni);

  const maggio = ritmoMese('2026-05', '2026-06-10');
  ok('un mese passato e\' chiuso e intero', maggio.chiuso && maggio.cumulato.length === 31 && maggio.proiezione === maggio.speso);
  ok('un mese futuro non ha giorni', ritmoMese('2026-07', '2026-06-10').giorno === 0);
  ok('senza storico non c\'e\' niente da confrontare', ritmoMese('2025-06', '2025-06-15').nMesiRif === 0);

  ok('giornoDentro: mese in corso -> giorno di oggi', giornoDentro('2026-06', '2026-06-10') === 10);
  ok('giornoDentro: mese passato -> ultimo giorno', giornoDentro('2026-02', '2026-06-10') === 28);
  ok('febbraio bisestile ha 29 giorni', giorniDelMese('2028-02') === 29);
  // febbraio si confronta alla pari: a fine febbraio il tipico e' il mese tipico intero
  const feb = ritmoMese('2027-02', '2027-02-28');
  ok('febbraio confrontato a fine mese con i mesi interi', feb.tipicoAOggi === feb.tipicoFine);
  ok('cumulato: un valore per giorno', cumulatoMese('2026-05').length === 31);
  state.movimenti = []; state._idxMovByMese = {};
}

console.log('\nritmo dell\'anno e una tantum');
{
  const { ritmoAnno, ritmoMese, giorniDel, giornoDentro } = await import('../js/services/ritmoService.js');
  const { baselineSpeseMensile, eUnaTantum, TAG_UNA_TANTUM } = await import('../js/services/movimentiService.js');
  const { TAG_UNA_TANTUM: tagBilancio } = await import('../js/services/bilancioService.js');
  // dati da aprile 2016 (primo anno a meta'), poi 100 EUR il 1° di ogni mese fino a giugno 2026;
  // nel luglio 2023 un saldo auto da 18.000 marcato una tantum
  const movs = [];
  const spesa = (data, imp, tag = []) => movs.push({ id: 'a' + movs.length, data, annomese: data.slice(0, 7), tipo: 'spesa', imp, tag });
  for (let a = 2016; a <= 2026; a++) for (let m = 1; m <= 12; m++) {
    const am = `${a}-${String(m).padStart(2, '0')}`;
    if (am < '2016-04' || am > '2026-06') continue;
    spesa(`${am}-01`, a === 2016 ? 40 : 100);
  }
  spesa('2023-07-24', 18000, [TAG_UNA_TANTUM]);
  state.movimenti = movs;
  state._idxMovByMese = {};
  for (const m of movs) (state._idxMovByMese[m.annomese] ??= []).push(m);

  ok('una sola regola per le una tantum (Bilancio e grafico)', tagBilancio === TAG_UNA_TANTUM && eUnaTantum({ tag: ['Una Tantum'] }));
  ok('anno bisestile: 366 giorni', giorniDel('2024') === 366 && giorniDel('2023') === 365);
  ok('giorno dell\'anno: 1° marzo 2024 e\' il 61°', giornoDentro('2024', '2024-03-01') === 61);

  const r26 = ritmoAnno('2026', '2026-06-18');
  ok('anno tipico: ultimi 5 anni chiusi', r26.nRif === 5, `${r26.nRif}`);
  ok('anno tipico senza il saldo una tantum', r26.tipicoFine === 1200, `${r26.tipicoFine}`);
  ok('anno in corso fermo a oggi', r26.cumulato.length === giornoDentro('2026', '2026-06-18') && !r26.chiuso);
  ok('proiezione d\'anno = speso + il solito che resta', vicino(r26.proiezione, r26.speso + r26.tipicoFine - r26.tipicoAOggi, 0.01));

  const r23 = ritmoAnno('2023', '2026-06-18');
  ok('il 2023 chiude con TUTTO lo speso, saldo compreso (come il riquadro)', r23.speso === 19200 && r23.chiuso, `${r23.speso}`);
  ok('...e dice quanto era una tantum', r23.unaTantum === 18000);
  ok('l\'anno precedente tratteggiato non ha il salto del saldo', ritmoAnno('2024', '2026-06-18').precedente.at(-1) === 1200);

  // il primo anno di dati parte ad aprile: e' un anno a meta' e non fa da riferimento
  const r21 = ritmoAnno('2021', '2026-06-18');
  ok('il primo anno a meta\' non fa da riferimento', r21.nRif === 4 && r21.tipicoFine === 1200, `${r21.nRif} anni, ${r21.tipicoFine}`);

  // mese tipico: la stessa regola, e il riquadro resta allineato al grafico
  const m23 = ritmoMese('2023-08', '2026-06-18');
  ok('mese tipico senza una tantum', m23.tipicoFine === 100 && baselineSpeseMensile('2023-08') === 100,
    `${m23.tipicoFine} / ${baselineSpeseMensile('2023-08')}`);
  state.movimenti = []; state._idxMovByMese = {};
}

console.log('\ngestione dei tag');
{
  const { pianoTag, controllaRinomina, elencoTag, normalizzaTag, eTagUnaTantum } = await import('../js/services/tagService.js');
  const movs = [
    { id: 'm1', data: '2025-07-01', tag: ['Sicilia', 'mare'] },
    { id: 'm2', data: '2025-07-03', tag: ['Sicilia'] },
    { id: 'm3', data: '2025-08-10', tag: ['mare'] },
    { id: 'm4', data: '2025-09-01', tag: [] },
    { id: 'm5', data: '2025-09-02' },
  ];
  // rinomina: tutti i movimenti col tag, e solo quelli
  const r1 = pianoTag(movs, 'Sicilia', 'Sicilia 2025');
  ok('rinomina: riscrive solo i movimenti col tag', r1.map(m => m.id).join() === 'm1,m2');
  ok('rinomina: il nome nuovo prende il posto del vecchio', JSON.stringify(r1[0].tag) === '["Sicilia 2025","mare"]');
  ok('rinomina: gli altri campi restano', r1[0].data === '2025-07-01' && r1[0].id === 'm1');
  ok('rinomina: i record originali non vengono toccati', movs[0].tag[0] === 'Sicilia');
  // unione: chi li aveva entrambi ne tiene uno solo
  const r2 = pianoTag(movs, 'mare', 'Sicilia');
  ok('unione: niente doppioni sul movimento che li aveva entrambi', JSON.stringify(r2.find(m => m.id === 'm1').tag) === '["Sicilia"]');
  ok('unione: il movimento che aveva solo il vecchio prende il nuovo', JSON.stringify(r2.find(m => m.id === 'm3').tag) === '["Sicilia"]');
  // eliminazione: il tag sparisce, il movimento resta
  const r3 = pianoTag(movs, 'Sicilia', null);
  ok('eliminazione: il tag sparisce dai movimenti', JSON.stringify(r3.map(m => m.tag)) === '[["mare"],[]]');
  ok('movimenti senza tag o senza campo tag: ignorati', pianoTag(movs, 'assente', 'x').length === 0);

  ok('nome vuoto rifiutato', !!controllaRinomina('mare', '   '));
  ok('nome con virgola rifiutato (separa i tag in inserimento)', !!controllaRinomina('mare', 'mare, sole'));
  ok('stesso nome rifiutato', !!controllaRinomina('mare', ' mare '));
  ok('cambio di sole maiuscole permesso', controllaRinomina('mare', 'Mare') === null);
  ok('"una tantum" non si rinomina', !!controllaRinomina('una tantum', 'straordinari') && !!controllaRinomina('Una Tantum', 'x'));
  ok('rinominare un tag IN "una tantum" e\' permesso (l\'interfaccia chiede conferma)', controllaRinomina('auto', 'una tantum') === null);
  ok('spazi ripuliti', normalizzaTag('  viaggio   Roma ') === 'viaggio Roma' && eTagUnaTantum(' UNA TANTUM '));

  // elenco: da movimenti, ricorrenze e anagrafica, con i conteggi
  state.movimenti = movs;
  state.ricorrenti = [{ id: 'r1', tag: ['abbonamenti'] }, { id: 'r2', tag: ['mare'] }];
  state.tag = [{ id: 't1', nome: 'mai usato' }, { id: 't2', nome: 'mare' }];
  const el = elencoTag();
  const di = (n) => el.find(t => t.nome === n);
  ok('elenco: tag dei movimenti con conteggio e ultimo uso', di('mare').movimenti === 2 && di('mare').ultimo === '2025-08-10');
  ok('elenco: conta anche le ricorrenze', di('mare').ricorrenze === 1 && di('abbonamenti').ricorrenze === 1 && di('abbonamenti').movimenti === 0);
  ok('elenco: include l\'anagrafica anche se mai usato', !!di('mai usato'));
  ok('elenco: nessun doppione fra anagrafica e movimenti', el.filter(t => t.nome === 'mare').length === 1);
  ok('elenco: ordinato per uso', el[0].movimenti >= el[el.length - 1].movimenti);
  ok('ricorrenze: il piano vale anche per loro', pianoTag(state.ricorrenti, 'mare', 'estate')[0].tag[0] === 'estate');
  state.movimenti = []; state.ricorrenti = []; state.tag = [];
}

console.log('\nfondo pensione come conto del patrimonio');
{
  const F = await import('../js/services/fondoPensioneService.js');
  const { saldoStimato } = await import('../js/services/contiService.js');
  const P = await import('../js/services/patrimonioService.js');
  const S = await import('../js/services/stipendiService.js');
  const annoOggi = new Date().getFullYear();
  const busta = (anno, mese, tfr, dip, az) => ({ id: `${anno}-${mese}`, anno, mese, tfr_a_fondo_pensione: tfr, cometa_dipendente: dip, cometa_azienda: az });
  const carica = ({ fondo = true, volontario = true } = {}) => {
    state.conti = [
      { id: 'c1', nome: 'Conto', tipo: 'liquidita', saldo_iniziale: 10000, data_saldo: '2016-01-01', attivo: true },
      { id: 'c2', nome: 'Cometa', tipo: 'investimenti', saldo_iniziale: 0, attivo: true, ...(fondo ? { fondoPensione: true } : {}) },
    ];
    state._idxContoByNome = Object.fromEntries(state.conti.map(c => [c.nome, c]));
    state.stipendi = [busta(2016, 4, 100, 50, 30), busta(2020, 6, 200, 100, 60), busta(annoOggi, 1, 300, 150, 90)];
    state.movimenti = [
      { id: 'e1', data: '2016-05-10', annomese: '2016-05', tipo: 'entrata', conto: 'Conto', imp: 2000, tag: [] },
      { id: 's1', data: '2020-07-10', annomese: '2020-07', tipo: 'spesa', conto: 'Conto', imp: 500, tag: [] },
      ...(volontario ? [{ id: 't1', data: `${annoOggi}-01-15`, annomese: `${annoOggi}-01`, tipo: 'trasferimento', conto: 'Conto', contoDest: 'Cometa', imp: 1000, tag: [] }] : []),
    ];
    state.snapshot = [{ id: '2020-07', annomese: '2020-07', netto: 11500 }];
    state.strumenti = []; state.mutuo = null; state.finanziamenti = []; state.eventiMutuo = []; state.ricorrenti = [];
  };
  carica();
  const busteTot = 180 + 360 + 540;

  ok('contributi di una busta = TFR + quota tua + quota datore', F.contributiBusta(state.stipendi[0]) === 180);
  ok('contributi cumulati fino a un mese', F.contributiBusteFino('2020-05') === 180 && F.contributiBusteFino('2020-06') === 540);
  ok('il conto fondo vale buste + versamenti volontari', saldoStimato(state.conti[1]) === busteTot + 1000, `${saldoStimato(state.conti[1])}`);
  ok('versamenti volontari dell\'anno', F.volontariTotale(annoOggi) === 1000 && F.volontariTotale(2020) === 0);

  // collegamento automatico, una volta sola
  const inv = (nome, extra = {}) => ({ nome, tipo: 'investimenti', attivo: true, ...extra });
  ok('si collega il conto investimenti che si chiama Cometa', F.contoDaCollegare([inv('Fideuram'), inv('Cometa')])?.nome === 'Cometa');
  ok('...anche "Fondo pensione"', F.contoDaCollegare([inv('Fondo Pensione')])?.nome === 'Fondo Pensione');
  ok('con due candidati non si indovina', F.contoDaCollegare([inv('Cometa'), inv('Fondo pensione')]) === null);
  ok('un conto gia\' segnato vince sempre', F.contoDaCollegare([inv('Cometa'), inv('Altro', { fondoPensione: true })]) === null);
  ok('non si collegano conti liquidita\' o archiviati', F.contoDaCollegare([{ nome: 'Cometa', tipo: 'liquidita' }, inv('Cometa vecchio', { attivo: false })]) === null);

  // patrimonio: oggi c'e' tutto il fondo, nel passato solo quanto era gia' versato
  const conFondo = P.serieStoricoPatrimonio().punti;
  const p = (am) => conFondo.find(x => x.annomese === am);
  ok('patrimonio di oggi con il fondo intero', P.patrimonioNetto() === 10000 + 2000 - 500 + busteTot, `${P.patrimonioNetto()}`);
  ok('storico: nel 2016 c\'era solo la prima busta', p('2016-05').valore === 10000 + 2000 + 180, `${p('2016-05').valore}`);
  ok('rilevazione salvata prima del collegamento: le si aggiunge il fondo di allora', p('2020-07').valore === 11500 + 540 && !p('2020-07').stima, `${p('2020-07').valore}`);
  ok('il patrimonio liquido non contiene il fondo', P.patrimonioLiquido() === 10000 + 2000 - 500 - 1000, `${P.patrimonioLiquido()}`);
  ok('...e nemmeno lo storico del liquido', P.liquidoFineAnno(2016) === 12000, `${P.liquidoFineAnno(2016)}`);
  ok('rilevazione nuova col fondo dentro: non si aggiunge due volte', P.nettoSnapshot({ annomese: '2026-01', netto: 99, fondoIncluso: true }) === 99);

  // senza conto fondo tutto resta com'era
  carica({ fondo: false });
  const senza = P.serieStoricoPatrimonio().punti;
  ok('senza conto fondo lo storico non cambia', senza.find(x => x.annomese === '2016-05').valore === 12000 && senza.find(x => x.annomese === '2020-07').valore === 11500);

  // sezione Stipendi: i volontari nel totale e nella deduzione dell'anno in corso
  carica();
  ok('totale versato al fondo con i volontari', S.versamentoFondoTotale().vol === 1000 && S.versamentoFondoTotale().tot === busteTot + 1000);
  const r = S.plafondFondo(annoOggi).riga;
  ok('deduzione dell\'anno in corso: quota tua + datore + volontari', r.dedotto === 150 + 90 + 1000 && r.volontari === 1000 && r.daBuste === 240, JSON.stringify({ d: r.dedotto, v: r.volontari }));
  ok('il TFR non e\' deducibile e non entra', r.dedotto < 300 + 150 + 90 + 1000);
  // una sola busta (gennaio) nell'anno: le 11 che mancano useranno ancora 11 x 240 di tetto
  ok('tetto residuo stimato con le buste che mancano', r.mesiMancanti === 11 && r.nonUsatoStimato === Math.max(0, Math.round((r.tetto - 1240 - 11 * 240) * 100) / 100),
    JSON.stringify({ m: r.mesiMancanti, s: r.nonUsatoStimato, t: r.tetto }));

  // regressione (esisteva gia' prima del fondo): storico filtrato senza investimenti
  carica({ fondo: false, volontario: false });
  state.conti.push({ id: 'c3', nome: 'ETF', tipo: 'investimenti', saldo_iniziale: 0, data_saldo: '2016-01-01', attivo: true });
  state._idxContoByNome = Object.fromEntries(state.conti.map(c => [c.nome, c]));
  state.movimenti.push({ id: 't2', data: '2020-07-20', annomese: '2020-07', tipo: 'trasferimento', conto: 'Conto', contoDest: 'ETF', imp: 3000, tag: [] });
  const senzaInv = P.serieStoricoPatrimonio(['investimenti']).punti;
  ok('filtro senza investimenti: prima del versamento i soldi erano ancora in liquidita\'',
    senzaInv.find(x => x.annomese === '2016-05').valore === 12000, `${senzaInv.find(x => x.annomese === '2016-05').valore}`);
  state.conti = []; state.movimenti = []; state.stipendi = []; state.snapshot = []; state._idxContoByNome = {};
}

console.log('\ninvestimenti: tipologia dello strumento e classificazione ricavata');
{
  const ST = await import('../js/services/strumentiService.js');
  const { classificazioneSuggerimento } = await import('../js/core/seed.js');
  const conto = (nome, extra = {}) => ({ id: 'c-' + nome, nome, tipo: 'investimenti', attivo: true, ...extra });
  const prop = (nome, c, vecchia = '') => ST.tipologiaProposta({ nome }, c, vecchia);
  // le scelte dell'utente sui suoi strumenti
  ok('PAC Fideuram -> Fondi', prop('PAC Fideuram', conto('Fideuram'), 'Azioni/ETF') === 'Fondi');
  ok('PAC ETF S&P500 (su Fideuram) -> ETF', prop('PAC ETF S&P500', conto('Fideuram'), 'Azioni/ETF') === 'ETF');
  ok('MSCI World USD -> ETF', prop('MSCI World USD', conto('Trade Republic')) === 'ETF');
  ok('Physical Gold USD -> ETF (e\' un ETC, come chiesto)', prop('Physical Gold USD', conto('Trade Republic')) === 'ETF');
  ok('azioni di un\'azienda -> Azioni', prop('Azioni Acme', conto('Trade Republic')) === 'Azioni' && prop('PAC Azioni Schneider', conto('Uptevia'), 'Azioni/ETF') === 'Azioni');
  ok('PAC Binance -> Crypto', prop('PAC Binance', conto('Binance'), 'Crypto') === 'Crypto');
  ok('nel conto del fondo pensione -> Fondo pensione', prop('Versamenti volontari', conto('Cometa', { fondoPensione: true })) === 'Fondo pensione');
  ok('PAC generico con vecchia categoria Azioni/ETF -> ETF', prop('PAC Revolut', conto('Revolut Investimenti'), 'Azioni/ETF') === 'ETF');
  ok('senza indizi resta da scegliere', prop('Boh', conto('Broker')) === '');
  ok('un conto che si chiama Cometa e\' previdenza anche senza il segno di fondo', prop('Versamenti volontari', conto('Cometa')) === 'Fondo pensione');

  const s1 = { id: 's1', nome: 'PAC Fideuram', contoId: 'c-Fideuram', tipologia: 'Fondi' };
  const s2 = { id: 's2', nome: 'Senza tipo', contoId: 'c-Fideuram' };
  ok('classificazione ricavata: Investimenti › tipologia › nome', JSON.stringify(ST.classificazioneDi(s1)) === '{"macro":"Investimenti","cat":"Fondi","sub":"PAC Fideuram"}');
  const movs = [
    { id: 'm1', tipo: 'trasferimento', strumentoId: 's1', macro: 'Investimenti', cat: 'Azioni/ETF', sub: 'PAC Fideuram', imp: 500 },
    { id: 'm2', tipo: 'trasferimento', strumentoId: 's1', macro: 'Investimenti', cat: 'Fondi', sub: 'PAC Fideuram', imp: 500 },
    { id: 'm3', tipo: 'trasferimento', strumentoId: 's1', macro: 'Investimenti', cat: '', sub: '', imp: 2000 },
    { id: 'm4', tipo: 'trasferimento', strumentoId: 's2', macro: 'Investimenti', cat: '', sub: '', imp: 10 },
    { id: 'm5', tipo: 'spesa', macro: 'Casa', cat: 'Utenze', sub: '', imp: 50 },
  ];
  const piano = ST.pianoClassificazione(movs, [s1, s2]);
  ok('si riscrivono solo i versamenti con la classificazione sbagliata', piano.map(m => m.id).join() === 'm1,m3');
  ok('i versamenti senza categoria la ricevono', piano.find(m => m.id === 'm3').cat === 'Fondi');
  ok('uno strumento senza tipologia non tocca i suoi versamenti', !piano.some(m => m.id === 'm4'));
  ok('importi e altri campi restano', piano[0].imp === 500 && piano[0].id === 'm1');

  // elenco Categorie degli investimenti: rispecchia gli strumenti aperti
  const cat = [
    { id: 'k1', macro: 'Investimenti', cat: 'Azioni/ETF', sub: 'PAC Fideuram' },
    { id: 'k2', macro: 'Investimenti', cat: 'Fondi', sub: 'PAC Fideuram' },
    { id: 'k3', macro: 'Casa', cat: 'Utenze', sub: '' },
  ];
  const chiuso = { id: 's3', nome: 'PAC chiuso', contoId: 'c-Fideuram', tipologia: 'ETF', chiuso: true };
  const pc = ST.pianoCategorieInvestimenti(cat, [s1, chiuso], [conto('Fideuram')]);
  ok('categorie: tolta la vecchia voce Azioni/ETF', pc.daTogliere.map(c => c.id).join() === 'k1');
  ok('categorie: le altre macro non si toccano', !pc.daTogliere.some(c => c.macro !== 'Investimenti'));
  ok('categorie: nessuna voce per gli strumenti chiusi', !pc.daAggiungere.length);

  // suggerimenti: un trasferimento ricorda dove vanno i soldi e in quale strumento
  const sugg = classificazioneSuggerimento({ tipo: 'trasferimento', macro: 'Investimenti', cat: 'Fondi', sub: 'PAC Fideuram', conto: 'Credem', contoDest: 'Fideuram', strumentoId: 's1' });
  ok('il suggerimento di un trasferimento ricorda destinazione e strumento', sugg.contoDest === 'Fideuram' && sugg.strumentoId === 's1');
  ok('quello di una spesa no', !('contoDest' in classificazioneSuggerimento({ tipo: 'spesa', macro: 'Casa' })));

  // ripartizione per tipologia
  state.conti = [conto('Fideuram'), conto('Binance')];
  state.strumenti = [s1, { id: 's4', nome: 'PAC Binance', contoId: 'c-Binance', tipologia: 'Crypto' }];
  state.movimenti = [
    { id: 'v1', tipo: 'trasferimento', strumentoId: 's1', contoDest: 'Fideuram', imp: 1000, data: '2025-01-01' },
    { id: 'v2', tipo: 'trasferimento', strumentoId: 's4', contoDest: 'Binance', imp: 250, data: '2025-01-01' },
  ];
  const rip = ST.ripartizionePerTipologia();
  ok('ripartizione del versato per tipologia', rip.Fondi === 1000 && rip.Crypto === 250, JSON.stringify(rip));
  state.conti = []; state.strumenti = []; state.movimenti = [];
}

console.log('\nconti: si scrive il valore di oggi');
{
  const { saldoStimato, saldoInizialePerValore } = await import('../js/services/contiService.js');
  const c = { id: 'cc', nome: 'Conto', tipo: 'liquidita', saldo_iniziale: 1000, data_saldo: '2026-01-01' };
  state.conti = [c]; state.strumenti = []; state.stipendi = [];
  state.movimenti = [
    { id: 'a', data: '2025-12-31', tipo: 'spesa', conto: 'Conto', imp: 999 },   // prima della data di partenza: non conta
    { id: 'b', data: '2026-03-10', tipo: 'spesa', conto: 'Conto', imp: 200 },
    { id: 'c', data: '2026-05-10', tipo: 'entrata', conto: 'Conto', imp: 500 },
    { id: 'd', data: '2026-06-10', tipo: 'trasferimento', conto: 'Conto', contoDest: 'Altro', imp: 100 },
  ];
  ok('saldo dai movimenti', saldoStimato(c) === 1200, `${saldoStimato(c)}`);
  const nuovo = { ...c, saldo_iniziale: saldoInizialePerValore(c, 1234.56) };
  ok('scritto il valore di oggi, il saldo e\' esattamente quello', saldoStimato(nuovo) === 1234.56, `${saldoStimato(nuovo)}`);
  ok('la data di partenza non cambia', nuovo.data_saldo === '2026-01-01');
  state.conti = [nuovo];
  state.movimenti.push({ id: 'e', data: '2026-12-06', tipo: 'spesa', conto: 'Conto', imp: 34.56 });
  ok('...e poi continua ad aggiornarsi coi movimenti', saldoStimato(nuovo) === 1200, `${saldoStimato(nuovo)}`);
  ok('valore uguale a quello dei movimenti: nulla cambia', saldoInizialePerValore(c, saldoStimato(c)) === c.saldo_iniziale);
  state.conti = []; state.movimenti = [];
}

console.log('\ntredicesima in busta separata e lettore PDF (3.55)');
{
  const { parseBusta } = await import('../js/services/pdfBustaPaga.js');
  const S = await import('../js/services/stipendiService.js');
  const { pianoSeed } = await import('../js/core/seedStipendi.js');
  // struttura vera dei cedolini Zucchetti, importi inventati
  const tredicesima = parseBusta([
    'SCHNEIDER ELECTRIC S.P.A.', 'Dicembre 2026 AGG.',
    "* * Z50000 13ma Mensilita' 20,00000 173,00000 ORE 3.460,00",
    '* Z00000 Contributo IVS 3.460,00 % 9,19000 317,97',
    'F03020 Ritenute IRPEF 1.000,00',
  ].join('\n'));
  ok('cedolino "AGG." con la 13ma Mensilita\' = tredicesima a parte', tredicesima.tipo === 'tredicesima' && !tredicesima.tredicesima_inclusa);
  ok('il datore e\' quello dell\'elenco dell\'app (Schneider)', tredicesima.datore === 'Schneider');
  const dicembre = parseBusta([
    'SCHNEIDER ELECTRIC S.P.A.', 'Dicembre 2026', 'Variabili di 11/2026',
    '* * Z00020 Retribuzione Ordinaria MP 20,00000 173,00000 ORE 3.460,00',
    '* Z00000 Contributo IVS 3.500,00 % 9,19000 321,65',
    '* Z00010 Contributo IVS agg. -8.000,00 CNG -80,00',
    '* Z00010 Contributo IVS agg. 7.500,00 % 1,00000 75,00',
    '* Z00071 Contributo CIGS 3.500,00 % 0,30000 10,50',
    'F03020 Ritenute IRPEF 700,00',
    'F09100 IRPEF netta Cong. 12,34',
  ].join('\n'));
  ok('la busta del mese non e\' presa per tredicesima', !dicembre.tipo && !dicembre.tredicesima_inclusa);
  // regressione: il conguaglio negativo diventava positivo e la seconda riga si perdeva
  ok('contributi INPS col conguaglio negativo: 321,65 - 80 + 75 + 10,50', dicembre.contributi_inps === 327.15, `${dicembre.contributi_inps}`);
  ok('IRPEF trattenuta comprende il conguaglio', dicembre.irpef_netta === 712.34, `${dicembre.irpef_netta}`);
  const inclusa = parseBusta([
    'BONFIGLIOLI', 'Dicembre 2023',
    '* * Z00020 Retribuzione Ordinaria 3.000,00',
    "* * Z50000 13ma Mensilita' 3.000,00",
  ].join('\n'));
  ok('13ª pagata dentro la busta del mese = "inclusa"', inclusa.tredicesima_inclusa === true && !inclusa.tipo);

  ok('la tredicesima ha un id suo, accanto al mese', S.idBusta(2026, 12, 'Schneider', 'tredicesima') === '2026-12-Schneider-13' && S.idBusta(2026, 12, 'Schneider') === '2026-12-Schneider');
  const anno = Array.from({ length: 12 }, (_, i) => ({ anno: 2026, mese: i + 1, datore: 'Schneider' }));
  ok('anno pieno con la tredicesima a parte = 13 mensilita\'', S.mensilitaDi([...anno, { anno: 2026, mese: 12, tipo: 'tredicesima' }]) === 13);
  ok('...come con la tredicesima inclusa', S.mensilitaDi(anno.map(b => b.mese === 12 ? { ...b, tredicesima_inclusa: true } : b)) === 13);
  ok('etichetta della busta', S.etichettaBusta({ anno: 2026, mese: 12, tipo: 'tredicesima' }) === 'Tredicesima 2026' && S.etichettaBusta({ anno: 2026, mese: 12 }) === 'Dicembre 2026');
  state.stipendi = [{ id: '2026-12-Schneider-13', anno: 2026, mese: 12, tipo: 'tredicesima' }, { id: '2026-12-Schneider', anno: 2026, mese: 12 }, { id: '2026-11-Schneider', anno: 2026, mese: 11 }];
  ok('nell\'anno la tredicesima viene dopo dicembre', S.stipendiAnno(2026).map(b => b.id).join() === '2026-11-Schneider,2026-12-Schneider,2026-12-Schneider-13');
  ok('nel grafico mese per mese ha l\'etichetta 13ª', S.nettoMensile(2026).map(x => x.label).join() === 'Nov,Dic,13ª');
  state.stipendi = [];

  // storico 2025: dicembre e tredicesima separati, la somma e' la busta accorpata di prima
  const { STIPENDI_SEED } = await import('../js/core/stipendiSeedData.js');
  const dic25 = STIPENDI_SEED.filter(b => b.anno === 2025 && b.mese === 12 && b.datore === 'Schneider');
  ok('storico: dicembre 2025 e la sua tredicesima sono due buste', dic25.length === 2 && dic25.some(S.eTredicesima));
  ok('...la cui somma e\' la busta accorpata di prima', Math.round(dic25.reduce((s, b) => s + b.netto, 0) * 100) / 100 === 4767.87);
  ok('...ognuna con lordo = netto + trattenute', dic25.every(b => Math.abs(b.netto + b.trattenute - b.lordo) < 0.01));

  // protezione: busta del mese corretta a mano che contiene ancora la 13ª
  const seed = [{ id: '2025-12-X', anno: 2025, mese: 12, datore: 'X', netto: 1 }, { id: '2025-12-X-13', anno: 2025, mese: 12, datore: 'X', netto: 1, tipo: 'tredicesima' }];
  const p = pianoSeed([{ id: '2025-12-X', anno: 2025, mese: 12, datore: 'X', netto: 2, manuale: true, tredicesima_inclusa: true }], seed);
  ok('busta corretta a mano con la 13ª dentro: la 13ª separata non si aggiunge', !p.daSeminare.some(b => b.id === '2025-12-X-13'));
  ok('senza correzione a mano invece si aggiunge', pianoSeed([], seed).daSeminare.length === 2);
}

console.log('\ntredicesime 2022-2024 separate, tredicesime parziali e ratei (3.56)');
{
  const { parseBusta } = await import('../js/services/pdfBustaPaga.js');
  const S = await import('../js/services/stipendiService.js');
  const { STIPENDI_SEED } = await import('../js/core/stipendiSeedData.js');
  // struttura vera, importi inventati: 13ª parziale (assunzione a fine maggio = 7/12)
  const parz = parseBusta(['Dicembre 2026 AGG.', "* * Z50000 13ma Mensilita' 20,00000 100,91666 ORE 2.018,33"].join('\n'));
  ok('tredicesima parziale: frazione dalle ore (100,92 su 173 = 7/12)', parz.tipo === 'tredicesima' && parz.frazione_mensilita === 0.583, `${parz.frazione_mensilita}`);
  const piena = parseBusta(['Dicembre 2026 AGG.', '* * 000250 GRATIFICA NATALIZIA 20,00000 173,00000 ORE 3.460,00'].join('\n'));
  ok('tredicesima piena (anche come "GRATIFICA NATALIZIA"): nessuna frazione', piena.tipo === 'tredicesima' && piena.frazione_mensilita == null);
  ok('mensilita\': tredicesima parziale = la sua frazione', S.mensilitaDi([{ tipo: 'tredicesima', frazione_mensilita: 0.583 }]) === 0.58);
  ok('mensilita\': ratei di tredicesima nella busta di cessazione = la loro quota', S.mensilitaDi([{ frazione_mensilita: 0.613, tredicesima_inclusa: true, quota_tredicesima: 0.417 }]) === 1.03);

  // storico: dicembre e tredicesima separati; la somma e' la busta accorpata di prima
  const accorpate = { 2022: ['Bonfiglioli', 4033.58], 2023: ['Bonfiglioli', 3972.87], 2024: ['Schneider', 3499.8] };
  for (const [anno, [datore, netto]] of Object.entries(accorpate)) {
    const dic = STIPENDI_SEED.filter(b => b.anno === +anno && b.mese === 12 && b.datore === datore);
    ok(`storico ${anno}: dicembre e tredicesima separati, somma uguale a prima`,
      dic.length === 2 && dic.some(S.eTredicesima) && Math.round(dic.reduce((s, b) => s + b.netto, 0) * 100) / 100 === netto && dic.every(b => Math.abs(b.netto + b.trattenute - b.lordo) < 0.01));
  }
  const t24 = STIPENDI_SEED.find(b => b.id === '2024-12-Schneider-13');
  ok('la tredicesima Schneider 2024 vale 7/12', t24 && t24.frazione_mensilita === 0.583);
  const mag24 = STIPENDI_SEED.find(b => b.id === '2024-05-Bonfiglioli');
  ok('maggio 2024 Bonfiglioli: ratei di tredicesima (5/12)', mag24.tredicesima_inclusa === true && mag24.quota_tredicesima === 0.417);
  state.stipendi = STIPENDI_SEED;
  for (const anno of ['2023', '2024', '2025']) ok(`${anno}: 13 mensilita\'`, S.mensilitaDi(S.stipendiAnno(anno)) === 13, `${S.mensilitaDi(S.stipendiAnno(anno))}`);
  state.stipendi = [];
}

console.log('\nandamento: i KPI sull\'anno (3.58)');
{
  const K = await import('../js/services/kpiService.js');
  const { bilancioTra } = await import('../js/services/bilancioService.js');
  const { todayISO } = await import('../js/core/utils.js');
  const idx = () => {
    state._idxMovByMese = {};
    for (const m of state.movimenti) (state._idxMovByMese[m.annomese] = state._idxMovByMese[m.annomese] || []).push(m);
    state._idxContoByNome = Object.fromEntries(state.conti.map(c => [c.nome, c]));
  };
  const mov = (id, data, tipo, imp, extra = {}) => ({ id, data, annomese: data.slice(0, 7), tipo, imp, tag: [], macro: '', cat: '', sub: '', ...extra });
  const base = () => {
    state.conti = []; state.strumenti = []; state.snapshot = []; state.stipendi = []; state.finanziamenti = [];
    state.mutuo = null; state.eventiMutuo = []; state.natura = { 'Svago›Cinema': 'D', 'Casa›Spesa': 'B' };
  };

  // Il 29 febbraio non esiste in ogni anno: il confronto non deve finire a marzo.
  ok('stesso giorno: 29/2 diventa 28/2 nell\'anno non bisestile', K.stessoGiorno('2028-02-29', 2027) === '2027-02-28');

  // "Stesso periodo dell'anno prima": l'anno in corso si ferma a oggi e si confronta
  // con lo stesso tratto, non con l'anno intero (che sembrerebbe sempre più alto).
  const p = K.periodoAnno(2026, '2026-06-15'), c = K.periodoConfronto(2026, '2026-06-15');
  ok('anno in corso: da gennaio a oggi', p.da === '2026-01-01' && p.a === '2026-06-15' && p.parziale);
  ok('confronto: lo stesso tratto dell\'anno prima', c.da === '2025-01-01' && c.a === '2025-06-15');
  ok('anno passato: intero, confrontato con l\'anno intero prima', K.periodoConfronto(2024, '2026-06-15').a === '2023-12-31');

  // Risparmio libero: una tantum fuori da ENTRAMBI i lati. La formula del compito
  // metteva il rimborso IRPEF al numeratore ma non al denominatore (32% invece di 18%).
  base();
  state.movimenti = [
    mov('e1', '2026-03-01', 'entrata', 3000, { macro: 'Entrate', cat: 'Stipendio', sub: 'Busta Paga' }),
    mov('e2', '2026-04-01', 'entrata', 1000, { macro: 'Entrate', cat: 'Rimborsi', tag: ['una tantum'] }),
    mov('s1', '2026-03-05', 'spesa', 1500, { macro: 'Casa', cat: 'Spesa' }),
    mov('s2', '2026-03-06', 'spesa', 900, { macro: 'Svago', cat: 'Cinema' }),
    mov('s3', '2026-03-07', 'spesa', 300, { macro: 'Svago', cat: 'Cinema', tag: ['una tantum'] }),
    mov('e0', '2025-03-01', 'entrata', 2000, { macro: 'Entrate', cat: 'Stipendio', sub: 'Busta Paga' }),
    mov('s0', '2025-03-05', 'spesa', 1800, { macro: 'Casa', cat: 'Spesa' }),
    mov('sx', '2025-09-01', 'spesa', 5000, { macro: 'Casa', cat: 'Spesa' }),   // dopo il 15/6: fuori dal confronto
  ];
  idx();
  const r = K.kpiAnno('risparmio', 2026, '2026-06-15');
  // (3000 − (1500 + 900)) / 3000 = 20%: né i 1000 di rimborso né i 300 una tantum
  ok('risparmio libero senza una tantum sopra e sotto', vicino(r.valore, 20, 0.01) && r.entrate === 3000, JSON.stringify({ v: r.valore, e: r.entrate }));
  // confronto fino al 15/6/2025: (2000 − 1800) / 2000 = 10%; la spesa di settembre non c'entra
  ok('il confronto si ferma allo stesso giorno dell\'anno prima', vicino(r.prec, 10, 0.01), String(r.prec));
  ok('tendenza e stato: 20% contro 10%, obiettivo 20%', r.tendenza === 'meglio' && r.stato === 'ok');
  // desideri: 900 / 3000 = 30%; il desiderio una tantum da 300 non entra (prima sì)
  const d = K.kpiAnno('desideri', 2026, '2026-06-15');
  ok('desideri senza il desiderio una tantum', vicino(d.valore, 30, 0.01), String(d.valore));

  // bilancioTra sull'anno intero = la riga di bilancioAnnuale: il refactor non sposta
  // niente, mutuo compreso (capitale abbinato rata per rata).
  state.mutuo = { importo_iniziale: 12000, tasso: 2, durata_mesi: 24, rata: 510.48, data_inizio: '2025-12-31', macro: 'Casa', cat: 'Affitto/Mutuo', sub: 'Rata Mutuo' };
  state.movimenti.push(mov('m1', '2026-01-31', 'spesa', 510.48, { macro: 'Casa', cat: 'Affitto/Mutuo', sub: 'Rata Mutuo' }));
  idx();
  const tra = bilancioTra('2026-01-01', '2026-12-31');
  const ann = bilAnn().find(x => x.anno === '2026');
  ok('bilancioTra sull\'anno = bilancioAnnuale', ['entrate', 'speso', 'capitaleDebito', 'risparmiato', 'tassoOrdinario', 'desideri'].every(k => tra[k] === ann[k]));
  ok('libero = risparmiato ordinario − capitale del mutuo', tra.capitaleDebito > 0 && vicino(tra.liberoOrdinario, tra.risparmiatoOrdinario - tra.capitaleDebito, 0.001));

  // Stato rispetto all'obiettivo: più alto è meglio (risparmio) o più basso (desideri).
  ok('stato: 17% su 20% è "quasi", 15% è "no"', K.statoKpi(17, 20, 'alto') === 'quasi' && K.statoKpi(15, 20, 'alto') === 'no');
  ok('stato: desideri 32% su tetto 30% "quasi", 38% "no", 28% "ok"', K.statoKpi(32, 30, 'basso') === 'quasi' && K.statoKpi(38, 30, 'basso') === 'no' && K.statoKpi(28, 30, 'basso') === 'ok');
  ok('senza tetto nessuno stato', K.statoKpi(38, null, 'basso') === null);
  ok('tendenza: desideri che salgono peggiorano', K.tendenza(38, 36, 'basso', '%') === 'peggio' && K.tendenza(20.2, 20, 'alto', '%') === 'uguale');

  // Mesi di emergenza: liquidità + Salvadanaio + investimenti, MAI il fondo pensione.
  base();
  const oggi = todayISO(), Y = Number(oggi.slice(0, 4));
  state.conti = [
    { id: 'c', nome: 'Conto', tipo: 'liquidita', saldo_iniziale: 3000, data_saldo: `${Y - 1}-01-01` },
    { id: 's', nome: 'Salvadanaio', tipo: 'risparmio', saldo_iniziale: 1000, data_saldo: `${Y - 1}-01-01` },
    { id: 'i', nome: 'Broker', tipo: 'investimenti', saldo_iniziale: 0, data_saldo: `${Y - 1}-01-01` },
    { id: 'f', nome: 'Fondo', tipo: 'investimenti', saldo_iniziale: 0, data_saldo: `${Y - 1}-01-01`, fondoPensione: true },
  ];
  state.strumenti = [{ id: 'si', nome: 'ETF', contoId: 'i', eventi: [{ tipo: 'sposta-in', data: `${Y - 1}-06-01`, v: 2000 }] },
    { id: 'sf', nome: 'Volontari', contoId: 'f', eventi: [{ tipo: 'sposta-in', data: `${Y - 1}-06-01`, v: 5000 }] }];
  // 12 mesi di spesa da 1000: il mese tipico è 1000 (spese pagate da conti non tracciati)
  state.movimenti = Array.from({ length: 12 }, (_, i) => mov('t' + i, `${Y - 1}-${String(i + 1).padStart(2, '0')}-10`, 'spesa', 1000, { macro: 'Casa', cat: 'Spesa' }));
  idx();
  const em = K.kpiAnno('emergenza', Y, oggi);
  ok('emergenza: (3000 + 1000 + 2000) / 1000 = 6 mesi, fondo escluso', vicino(em.valore, 6, 0.01) && em.disponibile === 6000 && em.stima === false, JSON.stringify({ v: em.valore, d: em.disponibile }));
  // il versato a una data: l'ETF entra a giugno dell'anno scorso
  ok('versato a una data', K.versatoInvestitoA(`${Y - 1}-05-31`) === 0 && K.versatoInvestitoA(oggi) === 2000);
  const inv = K.kpiAnno('investito', Y, oggi);
  ok('investito: 2000 / (12 × 1000) = 0,17 anni', vicino(inv.valore, 0.17, 0.001), String(inv.valore));

  // Una stima di liquidità negativa (succede nel 2016: ai movimenti manca qualcosa)
  // non diventa un numero: "non disponibile".
  // 50.000 entrati il 1° gennaio ma oggi ce ne sono 6.000: a fine anno scorso la
  // ricostruzione all'indietro dà 6.000 − 50.000, impossibile.
  state.movimenti = [...state.movimenti, mov('big', `${Y}-01-01`, 'entrata', 50000, { macro: 'Entrate', cat: 'Vendite' })];
  idx();
  const neg = K.storicoKpi('emergenza', oggi).find(x => x.anno === String(Y - 1));
  ok('stima negativa → nessun valore', neg && neg.valore === null, JSON.stringify(neg && { v: neg.valore, d: neg.disponibile, s: neg.stima, m: neg.mese }));
  // il primo anno con dati parte a gennaio qui; con dati da aprile è "incompleto"
  state.movimenti = [mov('a', `${Y - 1}-04-04`, 'spesa', 10, { macro: 'Casa', cat: 'Spesa' })]; idx();
  ok('primo anno da aprile segnato come incompleto', K.storicoKpi('risparmio', oggi).find(x => x.anno === String(Y - 1)).incompleto === `${Y - 1}-04`);
  base(); state.movimenti = []; idx();
}

console.log('\ndati fiscali nello store \'fisco\' (3.65, piano privacy passo 1)');
{
  // Dati INVENTATI: qui si prova il meccanismo, non i numeri veri.
  const finto = {
    dichiarazioni: [
      { anno: 2021, presentata: 2022, imponibile: 1000, ritenute: 300, impostaNetta: 200, rimborsoBusta: 100,
        detr: { lavDip: 10, recupero: 20, arredo: 0, totale: 30 } },
      { anno: 2020, presentata: 2021, imponibile: 900, ritenute: 250, impostaNetta: 250, rimborsoBusta: 0,
        detr: { lavDip: 5, recupero: 0, arredo: 0, totale: 5 } },
    ],
    certificati: [
      { anno: 2021, datore: 'Beta Srl', fonte: 'CU', imponibile: 400, irpefTrattenuta: 90 },
      { anno: 2021, datore: 'Alfa Spa', fonte: 'busta', imponibile: 600, irpefTrattenuta: 210, daVerificare: 'riga dubbia' },
      { anno: 2020, datore: 'Beta Srl', fonte: 'CU', imponibile: 900, irpefTrattenuta: 250 },
    ],
    interventi: [
      { tipo: 'Recupero edilizio', annoSpesa: 2021, spesa: 2000, rate: 10 },
      { tipo: 'Bonus arredo', annoSpesa: 2019, rataAnnua: 50, rate: 10 },
    ],
  };
  const rec = recordFisco(finto);
  ok('un record per riga, id unici', rec.length === 7 && new Set(rec.map(r => r.id)).size === 7);
  ok('id leggibili', rec.some(r => r.id === '730-2021') && rec.some(r => r.id === 'cu-2021-alfa-spa')
    && rec.some(r => r.id === 'int-bonus-arredo-2019'));
  // l'ordine dello store (per id) non e' quello giusto: dividiFisco lo ricostruisce
  const mescolati = [...rec].sort((a, b) => a.id < b.id ? 1 : -1);
  const st = dividiFisco(mescolati);
  ok('730 in ordine di anno', st.dichiarazioni.map(d => d.anno).join() === '2020,2021');
  ok('CU per anno, a parita\' nell\'ordine originale dei datori',
    st.certificati.map(c => `${c.anno} ${c.datore}`).join('|') === '2020 Beta Srl|2021 Beta Srl|2021 Alfa Spa');
  ok('interventi nell\'ordine originale', st.interventi.map(i => i.tipo).join() === 'Recupero edilizio,Bonus arredo');
  ok('in memoria niente campi tecnici', [...st.dichiarazioni, ...st.certificati, ...st.interventi]
    .every(r => !('id' in r) && !('genere' in r) && !('ordine' in r)));
  ok('stato -> record -> stato: identico', JSON.stringify(dividiFisco(recordFisco(st))) === JSON.stringify(st));

  // Excel: righe piatte e ritorno
  const righe = righeFisco(rec);
  ok('Excel: le detrazioni diventano colonne detr.*', righe[0]['detr.recupero'] === 20 && !('detr' in righe[0]));
  // simula sheet_to_json con defval '': ogni riga ha tutte le colonne, vuote dove manca il dato
  const colonne = [...new Set(righe.flatMap(r => Object.keys(r)))];
  const dalFoglio = righe.map(r => Object.fromEntries(colonne.map(c => [c, r[c] ?? ''])));
  const ritorno = fiscoDaRighe([...dalFoglio, { id: '', genere: '' }]);
  ok('Excel: andata e ritorno identici', JSON.stringify(ritorno.map(r => Object.keys(r).sort().map(k => [k, r[k]])))
    === JSON.stringify(rec.map(r => Object.keys(r).sort().map(k => [k, r[k]]))));
  ok('Excel: le righe vuote si scartano', ritorno.length === rec.length);

  // Il seed aggiunge solo cio' che manca e non tocca i record presenti
  const presenti = [{ ...rec[0], imponibile: 1234 }];
  const piano = pianoSeedFisco(presenti, rec);
  ok('seed: solo i mancanti', piano.length === rec.length - 1 && !piano.some(r => r.id === rec[0].id));
  ok('seed: niente da fare se ci sono tutti', pianoSeedFisco(rec, rec).length === 0);
  ok('seed: store vuoto (ripristino da backup vecchio) -> tutto', pianoSeedFisco([], rec).length === rec.length);

  // I calcoli leggono lo store, non il codice
  const salvato = state.fisco;
  state.fisco = st;
  ok('certificato dell\'anno dai dati dello store', certificatoDi(2021).imponibile === 1000
    && certificatoDi(2021).datori.join() === 'Beta Srl,Alfa Spa');
  ok('730 dai dati dello store', dichiarazioni().length === 2 && dichiarazioni()[1].anno === 2021);
  ok('detrazione pluriennale calcolata dagli interventi dello store', detrazionePluriennaleCalcolata(2022) === 150);
  const { saldoDichiarazioni } = await import('../js/services/stipendiService.js');
  ok('saldo dichiarazioni dai dati dello store', saldoDichiarazioni().anni === 2 && saldoDichiarazioni().ultimo.anno === 2021);
  state.fisco = { dichiarazioni: [], certificati: [], interventi: [] };
  ok('archivio fiscale vuoto: nessun errore', saldoDichiarazioni() === null && certificatoDi(2021) === null
    && creditiInMaturazione(2030).righe.length === 0);
  state.fisco = salvato;

  // Il seed riproduce esattamente i dati di prima
  const seed = dividiFisco(recordFiscoSeed());
  ok('seed: 730, CU e interventi tutti presenti', seed.dichiarazioni.length === 10
    && seed.certificati.length === 11 && seed.interventi.length === 8);
  ok('seed: id unici', new Set(recordFiscoSeed().map(r => r.id)).size === recordFiscoSeed().length);

  // Lo store e' dichiarato, caricato e nel backup (JSON ed Excel)
  const src = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  ok('store \'fisco\' dichiarato in db.js', /fisco:\s*\{\s*keyPath:\s*'id'/.test(src('js/core/db.js')));
  ok('store \'fisco\' nel backup JSON', /STORE_DATI = \[[^\]]*'fisco'/.test(src('js/services/backupService.js')));
  const xl = src('js/services/excelService.js');
  ok('foglio Fisco in export e import', xl.includes("sheet('Fisco'") && xl.includes("fisco: 'Fisco'")
    && xl.includes("haFoglio('Fisco')"));
  ok('seed fiscale chiamato all\'avvio', src('js/app.js').includes('await seedFiscoSeNecessario()'));
  // i dati personali stanno solo nel file seed (che il passo 2 cancellera')
  const fuori = ['js/core/dichiarazioni.js', 'js/core/fiscoUfficiale.js']
    .filter(f => /\{ anno: 20\d\d, (presentata|datore):/.test(src(f)));
  ok('nessun 730 o CU scritto nei moduli di calcolo', fuori.length === 0, fuori.join(', '));
}

console.log('\nnessun file orfano');
{
  // Ogni modulo in js/ deve essere raggiungibile da app.js seguendo gli import.
  // cometaEstrattoConto.js e' rimasto nel repository (e nella cache del telefono)
  // per mesi dopo che la schermata che lo usava era stata tolta.
  const radice = new URL('../', import.meta.url);
  const tutti = [];
  const scorri = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const u = new URL(e.name + (e.isDirectory() ? '/' : ''), d);
      if (e.isDirectory()) scorri(u); else if (e.name.endsWith('.js')) tutti.push(u.href);
    }
  };
  scorri(new URL('js/', radice));
  const visti = new Set(), coda = [new URL('js/app.js', radice).href];
  while (coda.length) {
    const f = coda.pop();
    if (visti.has(f)) continue;
    visti.add(f);
    const src = readFileSync(new URL(f), 'utf8');
    for (const m of src.matchAll(/(?:import\s[^;]*?from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g)) coda.push(new URL(m[1], f).href);
  }
  const orfani = tutti.filter(f => !visti.has(f)).map(f => f.slice(radice.href.length));
  ok('ogni modulo in js/ e\' usato dall\'app', orfani.length === 0, orfani.join(', '));
}


// ── navigazione: pile per scheda, indietro, pagina madre (3.59) ──
{
  const { creaNavigazione, genitoreDi, catenaDi, tabDi, hashDi } = await import('../js/core/navigazione.js');
  const { buildHash } = { buildHash: hashDi };
  // ogni rotta registrata in app.js ha una scheda (nessuna finisce nel vuoto)
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const rotte = [...app.matchAll(/registerRoute\('([a-z-]+)'/g)].map(m => m[1]);
  const principali = ['spese', 'movimenti', 'patrimonio', 'ricorrenti', 'analisi', 'impostazioni'];
  const senzaMadre = rotte.filter(r => !principali.includes(r) && genitoreDi(r, {}).name === 'spese' && r !== 'drill');
  ok('navigazione: ogni sottopagina ha una pagina madre esplicita', senzaMadre.length === 0, senzaMadre.join(', '));
  ok('navigazione: catena andamento → analisi', catenaDi('andamento', { voce: 'risparmio' }).map(c => c.name).join('>') === 'analisi>andamento');
  ok('navigazione: catena busta → stipendi → altro',
    catenaDi('stipendio-dettaglio', { id: 'x' }).map(c => c.name).join('>') === 'impostazioni>stipendi>stipendio-dettaglio');
  ok('navigazione: drill di una categoria risale al drill della macro',
    genitoreDi('drill', { macro: 'Casa', cat: 'Bollette', periodo: 'mese', mese: '2026-03' }).params.cat === undefined);
  ok('navigazione: movimenti filtrati hanno per madre Movimenti', tabDi('movimenti', { macro: 'Casa' }) === 'movimenti');

  // riapertura su una sottopagina: l'indietro porta alla madre (mai bloccati)
  let n = creaNavigazione();
  n.registra('andamento', { voce: 'emergenza' });
  ok('navigazione: avvio a freddo su sottopagina → scheda Analisi', n.tab === 'analisi');
  ok('navigazione: avvio a freddo, indietro → Analisi', n.destinazioneIndietro()?.hash === '#/analisi');

  // percorso normale dentro una scheda e cambio di scheda
  n = creaNavigazione();
  n.registra('analisi', {});
  n.registra('andamento', { voce: 'desideri' });
  n.impostaTitolo('Desideri');
  n.registra('bisogni', {});
  ok('navigazione: indietro torna alla pagina precedente', n.destinazioneIndietro()?.hash === buildHash('andamento', { voce: 'desideri' }));
  ok('navigazione: l\'etichetta usa il titolo mostrato dalla pagina', n.destinazioneIndietro()?.titolo === 'Desideri');
  n.registra('movimenti', { macro: 'Svago', da: '2026-01-01', a: '2026-12-16' });
  ok('navigazione: un link a Movimenti filtrati resta nella scheda Analisi', n.tab === 'analisi' && n.pila().length === 4);
  n.registra('spese', {}, 'spese');
  ok('navigazione: toccando un\'altra scheda si cambia scheda', n.tab === 'spese');
  ok('navigazione: tornando su Analisi la si ritrova dove era',
    n.destinazioneTab('analisi').hash === buildHash('movimenti', { macro: 'Svago', da: '2026-01-01', a: '2026-12-16' }));
  n.registra('movimenti', { macro: 'Svago', da: '2026-01-01', a: '2026-12-16' }, 'analisi');
  ok('navigazione: ritrovata, l\'indietro resta dentro Analisi', n.tab === 'analisi' && n.destinazioneIndietro()?.name === 'bisogni');
  ok('navigazione: tocco sulla scheda attiva → radice', n.destinazioneTab('analisi').hash === '#/analisi');
  n.registra('analisi', {}, 'analisi');
  ok('navigazione: la radice azzera la pila', n.pila().length === 1);

  // indietro del browser = hash già nella pila: si taglia, non si accumula
  n = creaNavigazione();
  n.registra('impostazioni', {});
  n.registra('stipendi', {});
  n.registra('stipendi-anno', { anno: '2025' });
  n.registra('stipendi', {});
  ok('navigazione: tornare a una pagina della pila la taglia lì', n.pila().length === 2);

  // frecce del mese nel drill: non riempiono la pila
  n = creaNavigazione();
  n.registra('spese', {});
  n.registra('drill', { macro: 'Casa', periodo: 'mese', mese: '2026-11' });
  n.registra('drill', { macro: 'Casa', periodo: 'mese', mese: '2026-10' });
  n.registra('drill', { macro: 'Casa', periodo: 'mese', mese: '2026-09' });
  ok('navigazione: cambiare mese non aggiunge passi', n.pila().length === 2 && n.destinazioneIndietro()?.hash === '#/spese');

  // inserimento lasciato a metà: tornando sulla scheda non si riapre il modulo
  n = creaNavigazione();
  n.registra('movimenti', {});
  n.registra('modifica', { id: 'm1' });
  n.registra('patrimonio', {}, 'patrimonio');
  ok('navigazione: tornando sulla scheda il modulo abbandonato non ricompare', n.destinazioneTab('movimenti').hash === '#/movimenti');
}


// ── una tantum: pagina dell'anno e togli/segna (3.60) ──
{
  const { applicaPatch } = await import('../js/services/movimentiService.js');
  const m = { id: 'a', tag: ['Una Tantum', 'casa'] };
  ok('togli "una tantum" senza badare alle maiuscole, gli altri tag restano', JSON.stringify(applicaPatch(m, { tagRemove: 'una tantum' }).tag) === '["casa"]');
  ok('togli non modifica l\'originale', m.tag.length === 2);
  const { conUnaTantum } = await import('../js/services/movimentiService.js');
  ok('interruttore acceso: aggiunge il tag una volta sola', JSON.stringify(conUnaTantum(['casa', 'Una Tantum'], true)) === '["casa","una tantum"]');
  ok('interruttore spento: toglie il tag e lascia gli altri', JSON.stringify(conUnaTantum(['Una Tantum', 'casa'], false)) === '["casa"]');
  ok('interruttore su un movimento senza tag', JSON.stringify(conUnaTantum(undefined, true)) === '["una tantum"]');
  ok('segna aggiunge senza doppioni', applicaPatch({ tag: ['una tantum'] }, { tagAdd: 'una tantum' }).tag.length === 1);

  const { unaTantumAnno, anniConMovimenti } = await import('../js/services/kpiService.js');
  const salva = state.movimenti;
  state.movimenti = [
    { id: 's', data: '2030-01-27', tipo: 'entrata', macro: 'Lavoro', cat: 'Stipendio', imp: 1000, tag: [] },
    { id: 'u', data: '2030-02-10', tipo: 'entrata', macro: 'Altro', cat: 'Rimborsi', imp: 500, tag: ['una tantum'] },
    { id: 'v', data: '2030-03-10', tipo: 'spesa', macro: 'Svago', cat: 'Viaggi', imp: 100, natura: 'D', tag: [] },
    { id: 'g', data: '2030-04-10', tipo: 'spesa', macro: 'Casa', cat: 'Arredo', imp: 2500, natura: 'D', tag: [] },
    { id: 'x', data: '2029-05-10', tipo: 'spesa', macro: 'Casa', cat: 'Arredo', imp: 3000, natura: 'D', tag: ['una tantum'] },
  ];
  const u = unaTantumAnno('2030', '2030-12-31');
  ok('una tantum: le segnate dell\'anno, non degli altri anni', u.movimenti.map(x => x.id).join() === 'u');
  ok('una tantum: entrate straordinarie', u.entrate === 500);
  // senza: (1000 − 2600) / 1000 = −160%; contandole: (1500 − 2600) / 1500 = −73,33%
  ok('una tantum: risparmio libero senza e contandole', u.tassoSenza === -160 && u.tassoCon === -73.33, `${u.tassoSenza} ${u.tassoCon}`);
  ok('una tantum: anni dal più recente, fino a oggi', anniConMovimenti('2030-12-31').join() === '2030,2029');
  state.movimenti = salva;
}


// ── 3.61: pulizia grafica, prestazioni, promemoria backup ──
{
  const { backupDaFare, GIORNI_PROMEMORIA_BACKUP } = await import('../js/services/backupService.js');
  ok('backup: mai fatto → promemoria', backupDaFare(null) === true);
  ok('backup: entro la soglia → niente promemoria', backupDaFare(GIORNI_PROMEMORIA_BACKUP) === false);
  ok('backup: oltre la soglia → promemoria', backupDaFare(GIORNI_PROMEMORIA_BACKUP + 1) === true);

  const leggi = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const sw = leggi('service-worker.js'), excel = leggi('js/services/excelService.js');
  const url = (src) => (src.match(/URL_XLSX = '([^']+)'/) || [])[1];
  ok('la libreria Excel: stessa URL in excelService e nel service worker', url(sw) && url(sw) === url(excel), `${url(sw)} / ${url(excel)}`);
  ok('index.html non carica la libreria Excel all\'avvio', !/xlsx/i.test(leggi('index.html').replace(/<!--[\s\S]*?-->/g, '')));
  ok('lo storico si importa solo al primo avvio (import dinamico)', !/^import .*storico\.js/m.test(leggi('js/core/seed.js')) && /import\('\.\.\/\.\.\/data\/storico\.js'\)/.test(leggi('js/core/seed.js')));

  // contrasto: il grigio delle scritte secondarie deve leggersi su ogni sfondo (WCAG AA 4,5:1)
  const css = leggi('css/styles.css');
  const colore = (n) => (css.match(new RegExp('--' + n + ':\\s*(#[0-9A-Fa-f]{6})')) || [])[1];
  const lum = (h) => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrasto = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  for (const sf of ['bg', 'surface', 'surface-2']) {
    const r = contrasto(colore('txt-3'), colore(sf));
    ok(`contrasto del grigio secondario su --${sf} ≥ 4,5:1`, r >= 4.5, r.toFixed(2));
  }
  // CSS: ogni classe definita è usata da qualche parte (niente regole morte)
  const sorgenti = [...(function* tutti(d) { for (const e of readdirSync(d, { withFileTypes: true })) { const u = new URL(e.name + (e.isDirectory() ? '/' : ''), d); if (e.isDirectory()) yield* tutti(u); else if (e.name.endsWith('.js')) yield readFileSync(u, 'utf8'); } })(new URL('../js/', import.meta.url))].join('\n') + leggi('index.html');
  const classi = new Set([...css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;|url\([^)]*\)/g, '').matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1]));
  const GENERATE = ['tipo-spesa', 'tipo-entrata', 'tipo-trasferimento'];   // `tipo-${m.tipo}`
  const morte = [...classi].filter(c => !sorgenti.includes(c) && !GENERATE.includes(c));
  ok('CSS: nessuna classe definita e mai usata', morte.length === 0, morte.join(', '));
  // gli stili scritti dentro le schermate non devono tornare a crescere
  const inline = [...sorgenti.matchAll(/style="(?![^"]*\$\{)[^"]*"/g)].length;
  ok('stili inline statici sotto controllo (≤ 200)', inline <= 200, String(inline));

  // ── 3.62: testo bianco sempre su blu pieno scuro; niente suggerimenti "Tocca…" a video ──
  const rSolid = contrasto('#FFFFFF', colore('accent-solid'));
  ok('bianco su --accent-solid ≥ 4,5:1', rSolid >= 4.5, rSolid.toFixed(2));
  const regole = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)];
  const biancoSuBluChiaro = regole.filter(([, , b]) => /color:\s*#fff\b/i.test(b) && /background[^;]*var\(--(accent|blue)\b(?!-solid)/.test(b)).map(([, s]) => s.trim());
  ok('nessun testo bianco sul blu chiaro (usare --accent-solid)', biancoSuBluChiaro.length === 0, biancoSuBluChiaro.join(' | '));
  const senzaCommenti = sorgenti.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const suggerimenti = [...senzaCommenti.matchAll(/>[^<>`]*\b[Tt]occa (un|una|per|il|la|Bisogno)\b[^<]*</g)].map(m => m[0].slice(0, 50));
  ok('niente suggerimenti "Tocca…" nelle schermate', suggerimenti.length === 0, suggerimenti.join(' | '));

  // ── 3.63: icone solo SVG dell'app (niente emoji), tipo prevalente di una macro ──
  const emoji = [...senzaCommenti.matchAll(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2B1B}\u{2B1C}\u{2705}\u{2795}\u{27A1}]\u{FE0F}?/gu)].map(m => m[0]);
  ok('nessuna emoji usata come icona nelle schermate', emoji.length === 0, [...new Set(emoji)].join(' '));

  const { tipoPrevalenteMacro } = await import('../js/services/movimentiService.js');
  const movsProva = [
    { macro: 'Casa', tipo: 'spesa', data: '2026-03-10', imp: 100 },
    { macro: 'Casa', tipo: 'spesa', data: '2026-12-20', imp: 999 },   // dopo "oggi": fuori
    { macro: 'Casa', tipo: 'spesa', data: '2025-03-01', imp: 80 },
    { macro: 'Casa', tipo: 'spesa', data: '2025-11-30', imp: 50 },
    { macro: 'Casa', tipo: 'spesa', data: '2025-12-31', imp: 70 },    // oltre lo stesso tratto: fuori
    { macro: 'Casa', tipo: 'entrata', data: '2026-01-05', imp: 500 }, // tipo non prevalente: fuori
    { macro: 'Entrate', tipo: 'entrata', data: '2026-02-01', imp: 2000 },
    { macro: 'Entrate', tipo: 'entrata', data: '2025-02-01', imp: 1000 },
  ];
  // card in alto delle pagine KPI: mattoni in euro e anello (cifre inventate)
  const { mattoniKpi, quotaObiettivo } = await import('../js/services/kpiService.js');
  const mR = mattoniKpi({ voce: 'risparmio', obiettivo: 20, entrate: 10000, libero: 1500 });
  ok('KPI risparmio: manca la differenza fino al 20% delle entrate', mR[2].val === 500 && mR[2].stato === 'manca' && mR[2].segno === '+', JSON.stringify(mR[2]));
  const mD = mattoniKpi({ voce: 'desideri', obiettivo: 30, entrate: 10000, desideri: 2500 });
  ok('KPI desideri: sotto il tetto mostra il margine', mD[2].lbl === 'Margine' && mD[2].val === 500 && mD[2].stato === 'ok', JSON.stringify(mD[2]));
  const mE = mattoniKpi({ voce: 'emergenza', obiettivo: 6, disponibile: 20000, tipica: 2000 });
  ok('KPI emergenza: oltre i 6 mesi', mE[2].val === 8000 && mE[2].stato === 'ok', JSON.stringify(mE[2]));
  ok('KPI emergenza senza disponibile: niente mattoni', mattoniKpi({ voce: 'emergenza', obiettivo: 6, disponibile: null, tipica: 2000 }).length === 0);
  ok('anello: quota dell\'obiettivo tra 0 e 1, nulla senza obiettivo',
    quotaObiettivo({ valore: 15, obiettivo: 20 }) === 0.75 && quotaObiettivo({ valore: 40, obiettivo: 20 }) === 1 && quotaObiettivo({ valore: 1, obiettivo: null }) === null);
  // obiettivi regolabili: predefiniti finché l'utente non li cambia, valori fuori misura rifiutati
  const { obiettivoDi, impostaObiettivo } = await import('../js/services/kpiService.js');
  const { state: st } = await import('../js/core/store.js');
  const naturaPrima = st.natura;
  st.natura = {};
  ok('obiettivi predefiniti: risparmio 20%, emergenza 6 mesi, investito nessuno',
    obiettivoDi('risparmio') === 20 && obiettivoDi('emergenza') === 6 && obiettivoDi('investito') === null);
  st.natura = { __obiettivoRisparmio: 25, __obiettivoEmergenza: 9, __obiettivoInvestito: 2 };
  ok('obiettivi impostati dall\'utente prevalgono', obiettivoDi('risparmio') === 25 && obiettivoDi('emergenza') === 9 && obiettivoDi('investito') === 2);
  let rifiutato = false;
  try { await impostaObiettivo('risparmio', 150); } catch { rifiutato = true; }
  ok('obiettivo fuori misura rifiutato prima di scrivere', rifiutato);
  st.natura = naturaPrima;
  // ── 3.64: il backup Excel porta anche bisogni/desideri, tetto e obiettivi ──
  const { righeNatura, naturaDaRighe } = await import('../js/services/excelService.js');
  const naturaProva = { 'Casa›Utenze': 'B', 'Tempo Libero›Ristoranti›Cena': 'D', __tettoDesideri: 30, __obiettivoRisparmio: 22.5, __obiettivoEmergenza: 8 };
  const andata = naturaDaRighe(righeNatura(naturaProva));
  ok('Excel: lo store natura va e torna identico', JSON.stringify(Object.fromEntries(andata.map(r => [r.chiave, r.valore]))) === JSON.stringify(naturaProva), JSON.stringify(andata));
  const daExcel = naturaDaRighe([{ Chiave: '__obiettivoRisparmio', Valore: '25,5' }, { Chiave: 'Casa›Affitto', Valore: 'd' }, { Chiave: 'Casa›X', Valore: 'forse' }, { Chiave: '', Valore: 'B' }]);
  ok('Excel: numeri con la virgola e B/D minuscoli letti, righe sporche scartate',
    daExcel.length === 2 && daExcel[0].valore === 25.5 && daExcel[1].valore === 'D', JSON.stringify(daExcel));
  const excelSrc = readFileSync(new URL('../js/services/excelService.js', import.meta.url), 'utf8');
  ok("Excel: il foglio Natura si scrive e si rilegge", /sheet\('Natura'/.test(excelSrc) && /natura: 'Natura'/.test(excelSrc) && /leggi\('Natura'\)/.test(excelSrc));

  ok('tipo prevalente di una macro', tipoPrevalenteMacro('Casa', movsProva) === 'spesa' && tipoPrevalenteMacro('Entrate', movsProva) === 'entrata');
}

console.log(`\n${passati} passati, ${falliti} falliti\n`);
process.exit(falliti ? 1 : 0);

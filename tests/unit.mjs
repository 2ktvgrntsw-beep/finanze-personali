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
  plafondOrdinarioDi, plafondAnno, anniPlafond, annoAdesione,
} from '../js/core/dichiarazioni.js';
import { certificatoDi } from '../js/core/fiscoUfficiale.js';
import { recordFisco, dividiFisco, righeFisco, fiscoDaRighe } from '../js/core/fiscoDati.js';
import { state } from '../js/core/store.js';
import { round2 } from '../js/core/utils.js';
import { bilancioAnnuale, TAG_UNA_TANTUM } from '../js/services/bilancioService.js';
import { deduzioniAnno, detrazioniAnnuali, attesoAnno } from '../js/services/fiscoService.js';
import { pianoMigrazione, versato, versatoConto, risolviStrumento, risultatiRealizzati } from '../js/services/strumentiService.js';
import { naturaDi, aggregaNatura, vociTra } from '../js/services/naturaService.js';
import { quotaDesideriSuEntrate, bilancioAnnuale as bilAnn } from '../js/services/bilancioService.js';
import { calcolaPiano } from '../js/services/prestitiService.js';
import { backupProva, DATORI_PROVA } from './fixture/backupProva.mjs';

let falliti = 0, passati = 0;
const ok = (nome, cond, extra = '') => {
  if (cond) { passati++; console.log(`  ok   ${nome}`); }
  else { falliti++; console.log(`  FAIL ${nome}${extra ? ' — ' + extra : ''}`); }
};
const vicino = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;

// Dalla 3.66 il codice non contiene dati: i test partono da un backup INVENTATO
// (tests/fixture/backupProva.mjs), caricato in state come farebbe refreshAll().
const PROVA = backupProva();
state.fisco = dividiFisco(PROVA.fisco);
state.stipendi = PROVA.stipendi;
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
  ok('quattro anni d\'imposta nel backup di prova', DICHIARAZIONI.length === 4, `trovati ${DICHIARAZIONI.length}`);
  ok('anni consecutivi 2022-2025',
    DICHIARAZIONI.every((d, i) => d.anno === 2022 + i));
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
  // sullo stesso imponibile l'imposta cambia di centinaia di euro.
  ok('2021 ha cinque scaglioni', scaglioniDi(2021).length === 5);
  ok('2022 ne ha quattro', scaglioniDi(2022).length === 4);
  ok('2024 ne ha tre', scaglioniDi(2024).length === 3);
  ok('2021: 27% sul secondo scaglione', scaglioniDi(2021)[1][1] === 0.27);
  ok('20.000 nel 2021 = 4.800', vicino(irpefPerScaglioni(20000, 2021), 4800, 0.01));
  ok('20.000 nel 2024 = 4.600', vicino(irpefPerScaglioni(20000, 2024), 4600, 0.01));
  ok('gli scaglioni 2021 non sono quelli del 2022',
    irpefPerScaglioni(40000, 2021) !== irpefPerScaglioni(40000, 2022));
}

console.log('\nplafond previdenza complementare');
{
  const p = plafondPrimaOccupazione(2025);
  ok('cinque anni di riferimento', p.primiCinqueAnni.length === 5);
  ok('residuo positivo e sotto il massimo teorico', p.residuo > 0 && p.residuo <= 25822.85);
  ok('incremento annuo mai oltre 2.582,29', p.incrementoAnnuo <= 2582.29);
  ok('tetto annuo = ordinario + incremento',
    vicino(p.tettoAnnuo, p.ordinario + p.incrementoAnnuo, 0.01));
  ok('anno di adesione ricavato dalle buste (prima busta con contributi al fondo)', annoAdesione() === 2022, `${annoAdesione()}`);
  ok('i cinque anni partono dall\'adesione', p.primiCinqueAnni.join() === '2022,2023,2024,2025,2026');
  ok('finestra chiusa al 25esimo anno di adesione', p.scadenza === 2046);

  // Il tetto ORDINARIO non e' una costante: la legge di bilancio 2026 lo ha portato da
  // 5.164,57 a 5.300. Trattarlo come fisso avrebbe falsato ogni percentuale dal 2026.
  ok('tetto ordinario 2025 = 5.164,57', plafondOrdinarioDi(2025) === 5164.57);
  ok('tetto ordinario 2026 = 5.300', plafondOrdinarioDi(2026) === 5300);
  // regressione 3.68: il recupero vale solo dal 6o al 25o anno di adesione. Prima si
  // contava anche nei primi cinque (qui 2022-2026), gonfiando il tetto di quegli anni.
  ok('nei primi cinque anni niente recupero', plafondPrimaOccupazione(2026).incrementoAnnuo === 0
    && plafondPrimaOccupazione(2026).tettoAnnuo === 5300, `${plafondPrimaOccupazione(2026).tettoAnnuo}`);
  ok('tetto con recupero dal sesto anno = 7.882,29',
    vicino(plafondPrimaOccupazione(2027).tettoAnnuo, 7882.29, 0.01),
    `${plafondPrimaOccupazione(2027).tettoAnnuo}`);
  ok('dopo il 25o anno il recupero finisce', plafondPrimaOccupazione(2047).incrementoAnnuo === 0);
  ok('il plafond arretrato non cambia con l\'anno: guarda i primi cinque',
    plafondPrimaOccupazione(2026).residuo === plafondPrimaOccupazione(2025).residuo);

  // riga della barra: l'anno in corso non ha ancora un 730 ma ha comunque un tetto
  const r26 = plafondAnno(2026);
  ok('2026 non e\' ancora dichiarato', r26.dichiarato === false && r26.dedotto === 0);
  ok('ma il tetto del 2026 c\'e\'', r26.tetto === 5300 && r26.tettoConRecupero === 5300);
  const r25 = plafondAnno(2025);
  ok('2025 dichiarato, quota calcolata sul tetto del suo anno',
    r25.dichiarato === true && r25.quota === Math.round(r25.dedotto / 5164.57 * 100), `${r25.quota}%`);
  ok('gli anni navigabili comprendono quello in corso',
    anniPlafond().includes(new Date().getFullYear()));
}

console.log('\ndetrazioni pluriennali');
{
  // Sugli anni dichiarati deve rispondere il 730, non la ricostruzione.
  for (const d of DICHIARAZIONI) {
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
  for (const d of DICHIARAZIONI) {
    const c = certificatoDi(d.anno);
    if (!c) continue;
    const atteso = c.imponibile + (d.altriRedditi || 0) - (d.oneriDeducibili || 0);
    ok(`${d.anno}: imponibile 730 spiegato dal certificato`, vicino(atteso, d.imponibile, 1.5),
      `certificato ${c.imponibile} + altri ${d.altriRedditi} - oneri ${d.oneriDeducibili} = ${atteso.toFixed(2)} vs 730 ${d.imponibile}`);
  }
  ok('nessuna riga da verificare nel backup di prova', certificatoDi(2025).daVerificare.length === 0);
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

console.log('\nsezione fisco: deduzioni e detrazioni');
{
  // DEDUZIONI. Il rigo 13 del 730 e' quasi sempre zero, ma non perche' non ci siano
  // deduzioni: i contributi al fondo li deduce il sostituto in busta, quindi al 730 il
  // reddito arriva gia' al netto. Qui devono esserci tutte le voci che abbassano
  // l'imponibile. Un 730 inventato con abitazione e oneri, sopra quelli di prova.
  const salvaFisco = state.fisco;
  const d25 = DICHIARAZIONI.find(d => d.anno === 2025);
  state.fisco = { ...salvaFisco, dichiarazioni: [...salvaFisco.dichiarazioni.filter(d => d.anno !== 2025),
    { ...d25, deduzioneAbit: 500, oneriDeducibili: 45, redditoComplessivo: d25.imponibile + 545 }] };
  const ded = deduzioniAnno(2025);
  const prev = d25.cometaOrdinario + d25.cometaPrimaOccupazione;
  ok('la previdenza complementare e\' fra le deduzioni', ded.voci.some(v => v.k === 'previdenza' && v.val === prev));
  ok('e cosi\' l\'abitazione principale', ded.voci.some(v => v.k === 'abitazione' && v.val === 500));
  ok('gli altri oneri deducibili compaiono quando ci sono', ded.voci.some(v => v.k === 'altri' && v.val === 45));
  ok('totale dedotto = somma delle voci', ded.totale === prev + 545, `${ded.totale}`);
  ok('aliquota marginale 2025 dagli scaglioni del 2025', ded.aliquotaMarginale === (d25.imponibile > 28000 ? 35 : 23), `${ded.aliquotaMarginale}`);
  ok('il risparmio stimato usa la marginale',
    vicino(ded.risparmioStimato, ded.totale * ded.aliquotaMarginale / 100, 0.01), `${ded.risparmioStimato}`);
  state.fisco = salvaFisco;
  ok('senza abitazione ne\' oneri restano solo le voci presenti', deduzioniAnno(2025).voci.length === 1);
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
  // Struttura vera di un cedolino, importi inventati. Prima il parser non leggeva
  // imponibili e IRPEF lorda: le buste caricate da PDF restavano senza, e il form non
  // permetteva nemmeno di scriverli a mano.
  const { parseBusta } = await import('../js/services/pdfBustaPaga.js');
  const testo = [
    'Agosto 2026',
    '* Z00000 Contributo IVS 3.900,00 % 9,19000 358,41',
    '* Z00071 Contributo CIGS 3.900,00 % 0,30000 11,70',
    'F02000 Imponibile IRPEF 3.400,00',
    'F02010 IRPEF lorda 950,00',
    'F03020 Ritenute IRPEF 950,00',
    'Imp. INPS', '31.000,00', 'Imp. IRPEF', '27.500,00',
  ].join('\n');
  const r = parseBusta(testo);
  ok('imponibile INPS = base del contributo IVS', r.imponibile_inps === 3900);
  ok('imponibile IRPEF del mese (non il progressivo annuo)', r.imponibile_irpef === 3400);
  ok('IRPEF lorda letta', r.irpef_lorda === 950);
  ok('contributi INPS = IVS + CIGS', r.contributi_inps === 370.11);
  ok('nessuna detrazione inventata se la voce non c\'è', r.detrazioni == null);
  const dic = parseBusta('Dicembre 2025\nF03300 Premi/altre somme detassati 1.200,00\nF03310 Imposta sost.premi/altSomme 60,00\nOneriDed Imponibile IRPEF lorda Detrazioni IRPEF trattenuta');
  ok('premi detassati e imposta sostitutiva letti', dic.premi_detassati === 1200 && dic.imposta_sostitutiva === 60);
  ok('la riga di intestazione senza importi non dà valori', dic.imponibile_irpef == null && dic.irpef_lorda == null);
}

console.log('\nfondo pensione: buste = 730, anno per anno (3.42)');
{
  // La quota deducibile di ogni cedolino e' quota tua + quota datore: sommata sulle buste
  // dell'anno deve ridare quanto dichiarato al 730.
  for (const d of DICHIARAZIONI) {
    const buste = PROVA.stipendi.filter(s => s.anno === d.anno)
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

console.log('\nbollette: la modifica conserva i campi');
{
  const { componiBolletta } = await import('../js/services/energiaService.js');
  // regressione: modificare una bolletta precaricata azzerava bonus e nota
  const conBonus = { ...PROVA.bollette[0], bonus: 12.5, note: 'nota di prova' };
  const mod = componiBolletta({ ...conBonus }, conBonus.id);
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
  ok('si collega il conto investimenti che si chiama Cometa', F.contoDaCollegare([inv('Banca Invest'), inv('Cometa')])?.nome === 'Cometa');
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
  const { classificazioneSuggerimento } = await import('../js/services/suggerimentiService.js');
  const conto = (nome, extra = {}) => ({ id: 'c-' + nome, nome, tipo: 'investimenti', attivo: true, ...extra });
  const prop = (nome, c, vecchia = '') => ST.tipologiaProposta({ nome }, c, vecchia);
  // le scelte dell'utente sui suoi strumenti
  ok('PAC Fondi -> Fondi', prop('PAC Fondi', conto('Banca Invest'), 'Azioni/ETF') === 'Fondi');
  ok('PAC ETF (in banca) -> ETF', prop('PAC ETF Europa', conto('Banca Invest'), 'Azioni/ETF') === 'ETF');
  ok('indice MSCI -> ETF', prop('MSCI Europa', conto('Broker')) === 'ETF');
  ok('oro -> ETF (e\' un ETC, come chiesto)', prop('Oro Gold', conto('Broker')) === 'ETF');
  ok('azioni di un\'azienda -> Azioni', prop('Azioni Acme', conto('Broker')) === 'Azioni' && prop('PAC Azioni Acme', conto('Broker Azioni'), 'Azioni/ETF') === 'Azioni');
  ok('PAC Crypto -> Crypto', prop('PAC Crypto', conto('Exchange'), 'Crypto') === 'Crypto');
  ok('nel conto del fondo pensione -> Fondo pensione', prop('Versamenti volontari', conto('Cometa', { fondoPensione: true })) === 'Fondo pensione');
  ok('PAC generico con vecchia categoria Azioni/ETF -> ETF', prop('PAC Mensile', conto('Broker'), 'Azioni/ETF') === 'ETF');
  ok('senza indizi resta da scegliere', prop('Boh', conto('Broker')) === '');
  ok('un conto che si chiama Cometa e\' previdenza anche senza il segno di fondo', prop('Versamenti volontari', conto('Cometa')) === 'Fondo pensione');

  const s1 = { id: 's1', nome: 'PAC Fondi', contoId: 'c-Banca', tipologia: 'Fondi' };
  const s2 = { id: 's2', nome: 'Senza tipo', contoId: 'c-Banca' };
  ok('classificazione ricavata: Investimenti › tipologia › nome', JSON.stringify(ST.classificazioneDi(s1)) === '{"macro":"Investimenti","cat":"Fondi","sub":"PAC Fondi"}');
  const movs = [
    { id: 'm1', tipo: 'trasferimento', strumentoId: 's1', macro: 'Investimenti', cat: 'Azioni/ETF', sub: 'PAC Fondi', imp: 500 },
    { id: 'm2', tipo: 'trasferimento', strumentoId: 's1', macro: 'Investimenti', cat: 'Fondi', sub: 'PAC Fondi', imp: 500 },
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
    { id: 'k1', macro: 'Investimenti', cat: 'Azioni/ETF', sub: 'PAC Fondi' },
    { id: 'k2', macro: 'Investimenti', cat: 'Fondi', sub: 'PAC Fondi' },
    { id: 'k3', macro: 'Casa', cat: 'Utenze', sub: '' },
  ];
  const chiuso = { id: 's3', nome: 'PAC chiuso', contoId: 'c-Banca', tipologia: 'ETF', chiuso: true };
  const pc = ST.pianoCategorieInvestimenti(cat, [s1, chiuso], [conto('Banca')]);
  ok('categorie: tolta la vecchia voce Azioni/ETF', pc.daTogliere.map(c => c.id).join() === 'k1');
  ok('categorie: le altre macro non si toccano', !pc.daTogliere.some(c => c.macro !== 'Investimenti'));
  ok('categorie: nessuna voce per gli strumenti chiusi', !pc.daAggiungere.length);

  // suggerimenti: un trasferimento ricorda dove vanno i soldi e in quale strumento
  const sugg = classificazioneSuggerimento({ tipo: 'trasferimento', macro: 'Investimenti', cat: 'Fondi', sub: 'PAC Fondi', conto: 'Conto Corrente', contoDest: 'Banca', strumentoId: 's1' });
  ok('il suggerimento di un trasferimento ricorda destinazione e strumento', sugg.contoDest === 'Banca' && sugg.strumentoId === 's1');
  ok('quello di una spesa no', !('contoDest' in classificazioneSuggerimento({ tipo: 'spesa', macro: 'Casa' })));

  // ripartizione per tipologia
  state.conti = [conto('Banca'), conto('Exchange')];
  state.strumenti = [s1, { id: 's4', nome: 'PAC Crypto', contoId: 'c-Exchange', tipologia: 'Crypto' }];
  state.movimenti = [
    { id: 'v1', tipo: 'trasferimento', strumentoId: 's1', contoDest: 'Banca', imp: 1000, data: '2025-01-01' },
    { id: 'v2', tipo: 'trasferimento', strumentoId: 's4', contoDest: 'Exchange', imp: 250, data: '2025-01-01' },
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
  // struttura vera dei cedolini, nomi e importi inventati
  const tredicesima = parseBusta([
    'ALFA SPA', 'Dicembre 2026 AGG.',
    "* * Z50000 13ma Mensilita' 20,00000 173,00000 ORE 3.460,00",
    '* Z00000 Contributo IVS 3.460,00 % 9,19000 317,97',
    'F03020 Ritenute IRPEF 1.000,00',
  ].join('\n'), null, DATORI_PROVA);
  ok('cedolino "AGG." con la 13ma Mensilita\' = tredicesima a parte', tredicesima.tipo === 'tredicesima' && !tredicesima.tredicesima_inclusa);
  // 3.66: i datori non sono piu' scritti nel codice, si riconoscono fra quelli gia' nelle buste
  ok('il datore e\' riconosciuto fra quelli gia\' nelle buste', tredicesima.datore === DATORI_PROVA[0], `${tredicesima.datore}`);
  ok('datore sconosciuto: nessun datore inventato', !parseBusta('GAMMA SNC\nDicembre 2026', null, DATORI_PROVA).datore);
  const dicembre = parseBusta([
    'ALFA SPA', 'Dicembre 2026', 'Variabili di 11/2026',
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
    'BETA SRL', 'Dicembre 2023',
    '* * Z00020 Retribuzione Ordinaria 3.000,00',
    "* * Z50000 13ma Mensilita' 3.000,00",
  ].join('\n'));
  ok('13ª pagata dentro la busta del mese = "inclusa"', inclusa.tredicesima_inclusa === true && !inclusa.tipo);

  ok('la tredicesima ha un id suo, accanto al mese', S.idBusta(2026, 12, 'Alfa', 'tredicesima') === '2026-12-Alfa-13' && S.idBusta(2026, 12, 'Alfa') === '2026-12-Alfa');
  const anno = Array.from({ length: 12 }, (_, i) => ({ anno: 2026, mese: i + 1, datore: 'Alfa' }));
  ok('anno pieno con la tredicesima a parte = 13 mensilita\'', S.mensilitaDi([...anno, { anno: 2026, mese: 12, tipo: 'tredicesima' }]) === 13);
  ok('...come con la tredicesima inclusa', S.mensilitaDi(anno.map(b => b.mese === 12 ? { ...b, tredicesima_inclusa: true } : b)) === 13);
  ok('etichetta della busta', S.etichettaBusta({ anno: 2026, mese: 12, tipo: 'tredicesima' }) === 'Tredicesima 2026' && S.etichettaBusta({ anno: 2026, mese: 12 }) === 'Dicembre 2026');
  state.stipendi = [{ id: '2026-12-Alfa-13', anno: 2026, mese: 12, tipo: 'tredicesima' }, { id: '2026-12-Alfa', anno: 2026, mese: 12 }, { id: '2026-11-Alfa', anno: 2026, mese: 11 }];
  ok('nell\'anno la tredicesima viene dopo dicembre', S.stipendiAnno(2026).map(b => b.id).join() === '2026-11-Alfa,2026-12-Alfa,2026-12-Alfa-13');
  // regressione 4.12: caricata dicembre, in alto restava la tredicesima (ordine alfabetico degli id)
  ok('negli elenchi la busta di dicembre e\' piu\' recente della tredicesima', S.stipendiOrdinati().map(b => b.id).join() === '2026-12-Alfa,2026-12-Alfa-13,2026-11-Alfa');
  ok('nel grafico mese per mese ha l\'etichetta 13ª', S.nettoMensile(2026).map(x => x.label).join() === 'Nov,Dic,13ª');
  state.stipendi = [];

  // backup di prova: dicembre e tredicesima sono due buste, ognuna con lordo = netto + trattenute
  const dic25 = PROVA.stipendi.filter(b => b.anno === 2025 && b.mese === 12);
  ok('dicembre e la sua tredicesima sono due buste', dic25.length === 2 && dic25.some(S.eTredicesima));
  ok('...ognuna con lordo = netto + trattenute', dic25.every(b => Math.abs(b.netto + b.trattenute - b.lordo) < 0.01));
}

console.log('\nconguaglio IRPEF a credito: trattenute negative (4.11)');
{
  const { parseBusta, totaliDaPosizione } = await import('../js/services/pdfBustaPaga.js');
  const S = await import('../js/services/stipendiService.js');
  // struttura vera, importi inventati: competenze 3.000, trattenute -100, netto 3.100
  const pos = (y, txt) => ({ x: 550, y, txt });
  const tot = totaliDaPosizione([pos(210, '200,00'), pos(174, '13,00'), pos(136, '3.000,00'), pos(123, '-100,00'), pos(93, '3.100,00')]);
  ok('totali col segno: competenze - trattenute = netto', tot && tot.trattenute === -100 && tot.netto === 3100, JSON.stringify(tot));
  const righe = ['Dicembre 2026', '* * Z00020 Retribuzione Ordinaria 3.000,00', 'VV0011 Tratt.Auto Uso 150,00', '* Z00000 Contributo IVS 3.000,00 % 9,19000 300,00', 'F02010 IRPEF lorda 500,00', 'F03020 Ritenute IRPEF 500,00', 'F09100 IRPEF netta           Cong. -1.050,00'];
  const b = parseBusta(righe.join('\n'), tot);
  ok('IRPEF negativa letta, col conguaglio a parte', b.irpef_netta === -550 && b.conguaglio_irpef === -1050, JSON.stringify(b));
  ok('netto, trattenute e lordo letti', b.netto === 3100 && b.trattenute === -100 && b.lordo === 3000);
  ok('senza conguaglio un\'IRPEF quasi zero resta un errore di lettura', parseBusta('Dicembre 2026\nF03020 Ritenute IRPEF 5,00').irpef_netta == null);
  const t = S.dettaglioTrattenute(b);
  ok('nel dettaglio IRPEF e conguaglio separati, e la somma torna', t.voci.map(v => v.nome + v.val).join() === 'Contributi INPS300,IRPEF500,Conguaglio IRPEF-1050' && t.residuo === 0 && t.totale === -250, JSON.stringify(t));
}

console.log('\ntredicesime parziali e ratei (3.56)');
{
  const { parseBusta } = await import('../js/services/pdfBustaPaga.js');
  const S = await import('../js/services/stipendiService.js');
  // struttura vera, importi inventati: 13ª parziale (7 mesi su 12)
  const parz = parseBusta(['Dicembre 2026 AGG.', "* * Z50000 13ma Mensilita' 20,00000 100,91666 ORE 2.018,33"].join('\n'));
  ok('tredicesima parziale: frazione dalle ore (100,92 su 173 = 7/12)', parz.tipo === 'tredicesima' && parz.frazione_mensilita === 0.583, `${parz.frazione_mensilita}`);
  const piena = parseBusta(['Dicembre 2026 AGG.', '* * 000250 GRATIFICA NATALIZIA 20,00000 173,00000 ORE 3.460,00'].join('\n'));
  ok('tredicesima piena (anche come "GRATIFICA NATALIZIA"): nessuna frazione', piena.tipo === 'tredicesima' && piena.frazione_mensilita == null);
  ok('mensilita\': tredicesima parziale = la sua frazione', S.mensilitaDi([{ tipo: 'tredicesima', frazione_mensilita: 0.583 }]) === 0.58);
  ok('mensilita\': ratei di tredicesima nella busta di cessazione = la loro quota', S.mensilitaDi([{ frazione_mensilita: 0.613, tredicesima_inclusa: true, quota_tredicesima: 0.417 }]) === 1.03);

  state.stipendi = PROVA.stipendi;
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
  // secondo numero (3.70): con il fondo pensione = buste fino al mese + volontari fino al giorno
  {
    const movPrima = state.movimenti, stipPrima = state.stipendi;
    state.stipendi = [{ anno: Y - 1, mese: 6, tfr_a_fondo_pensione: 300, cometa_dipendente: 100, cometa_azienda: 100 }];
    state.movimenti = [...movPrima, mov('vol', `${Y - 1}-07-01`, 'trasferimento', 1000, { conto: 'Conto', contoDest: 'Fondo' })];
    idx();
    const FP = await import('../js/services/fondoPensioneService.js');
    ok('versato al fondo a una data: buste + volontari', FP.versatoFondoA(`${Y - 1}-06-30`) === 500 && FP.versatoFondoA(oggi) === 1500,
      `${FP.versatoFondoA(`${Y - 1}-06-30`)} / ${FP.versatoFondoA(oggi)}`);
    const conF = K.kpiAnno('investito', Y, oggi);
    ok('investito con il fondo: (2000 + 1500) / 12000 = 0,29; la voce resta 0,17',
      vicino(conF.conFondo, 0.29, 0.001) && vicino(conF.valore, 0.17, 0.001), JSON.stringify({ c: conF.conFondo, v: conF.valore }));
    state.movimenti = movPrima; state.stipendi = stipPrima; idx();
  }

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

  // Lo store e' dichiarato, caricato e nel backup (JSON ed Excel)
  const src = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  ok('store \'fisco\' dichiarato in db.js', /fisco:\s*\{\s*keyPath:\s*'id'/.test(src('js/core/db.js')));
  ok('store \'fisco\' nel backup JSON', /STORE_DATI = \[[^\]]*'fisco'/.test(src('js/services/backupService.js')));
  const xl = src('js/services/excelService.js');
  ok('foglio Fisco in export e import', xl.includes("sheet('Fisco'") && xl.includes("fisco: 'Fisco'")
    && xl.includes("haFoglio('Fisco')"));
  // dalla 3.66 i dati arrivano solo dal backup: nessun 730 nel codice
  const fuori = ['js/core/dichiarazioni.js', 'js/core/fiscoUfficiale.js']
    .filter(f => /\{ anno: 20\d\d, (presentata|datore):/.test(src(f)));
  ok('nessun 730 o CU scritto nei moduli di calcolo', fuori.length === 0, fuori.join(', '));
}

console.log('\nniente dati nel codice: tutto dal backup (3.66, piano privacy passo 2)');
{
  const leggi = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const esiste = (f) => { try { readFileSync(new URL('../' + f, import.meta.url)); return true; } catch { return false; } };
  // I seed sono stati TOLTI, non svuotati: un seed vuoto con la logica a impronta avrebbe
  // cancellato dal telefono le buste e le bollette che ci sono gia'.
  const via = ['data/storico.js', 'js/core/seed.js', 'js/core/seedStipendi.js', 'js/core/seedBollette.js',
    'js/core/seedConsumiMensili.js', 'js/core/seedFisco.js', 'js/core/stipendiSeedData.js',
    'js/core/bolletteSeedData.js', 'js/core/consumiMensiliSeedData.js', 'js/core/fiscoSeedData.js'];
  ok('i file di dati e di seed non esistono piu\'', via.every(f => !esiste(f)), via.filter(esiste).join(', '));
  const sw = leggi('service-worker.js');
  ok('...e non sono nella cache del service worker', via.every(f => !sw.includes(f.split('/').pop())));
  const app = leggi('js/app.js');
  ok('l\'avvio non chiama nessun seed', !/seed\w*SeNecessario|from '\.\/core\/seed/i.test(app));
  const dati = readdirSync(new URL('../js/core/', import.meta.url)).filter(f => /SeedData/.test(f));
  ok('nessun nuovo file *SeedData in js/core', dati.length === 0, dati.join(', '));

  // app vuota: la prima schermata propone il ripristino, lo stesso di Impostazioni
  const spese = leggi('js/components/spese.js'), imp = leggi('js/components/impostazioni.js');
  ok('Spese vuota: "Ripristina da backup"', /if \(!state\.movimenti\.length\) return _benvenuto/.test(spese)
    && spese.includes('benv-ripristina') && spese.includes('ripristinaDaFile('));
  ok('Impostazioni usa lo stesso ripristino', imp.includes('ripristinaDaFile('));

  // datori: ricavati dalle buste, in ordine di prima busta, colori fissi per posizione
  const S = await import('../js/services/stipendiService.js');
  state.stipendi = PROVA.stipendi;
  ok('datori dalle buste, dal primo all\'ultimo', S.datori().map(d => d.nome).join() === DATORI_PROVA.join());
  ok('colori della paletta in ordine', S.datori().map(d => d.colore).join() === S.PALETTA_DATORI.slice(0, 2).join());
  ok('datore sconosciuto: colore neutro e in fondo', S.coloreDatore('Gamma') === '#8B96AB' && S.ordineDatore('Gamma') === 99);
  state.stipendi = [];
  ok('senza buste nessun datore', S.datori().length === 0);

  // anno di adesione al fondo: dalle buste, poi dai 730, poi l'anno in corso
  ok('adesione senza buste: dal primo 730 con contributi al fondo', annoAdesione() === 2022, `${annoAdesione()}`);
  const salvaFisco = state.fisco;
  state.fisco = { dichiarazioni: [], certificati: [], interventi: [] };
  ok('adesione senza dati: l\'anno in corso', annoAdesione() === new Date().getFullYear());
  ok('plafond senza dati: nessun errore', plafondPrimaOccupazione(new Date().getFullYear()).residuo >= 0);
  state.fisco = salvaFisco;
  state.stipendi = PROVA.stipendi;
}

console.log('\nfisco e dichiarazioni (3.67)');
{
  const U = await import('../js/core/utils.js');
  // regressione: Intl 'it-IT' non mette il punto sotto i 10.000 ("1234,56 €")
  ok('euro: punto anche sotto i 10.000', U.fmtEUR(1234.56) === '1.234,56\u00a0€', U.fmtEUR(1234.56));
  ok('euro: milioni e negativi', U.fmtEUR(1234567.891) === '1.234.567,89\u00a0€' && U.fmtEUR(-1234.5) === '−1.234,50\u00a0€');
  ok('euro: niente "-0,00"', U.fmtEUR(-0.001) === '0,00\u00a0€');
  ok('euro: arrotondamento come prima', U.fmtEUR(999.995) === '1.000,00\u00a0€' && U.fmtEUR(0.1 + 0.2) === '0,30\u00a0€');
  ok('euro interi senza ",00"', U.fmtEURint(12345) === '12.345\u00a0€' && U.fmtEURint(12345.5) === '12.345,50\u00a0€');
  ok('euro compatti col punto', U.fmtEUR0(1234.56) === '1.235\u00a0€');
  ok('numeri col punto', U.fmtNum(2500) === '2.500' && U.fmtNum(812) === '812');
  const sorgenti = ['js/components/stipendi.js', 'js/components/energia.js', 'js/components/energiaBollette.js', 'js/components/fisco.js']
    .filter(f => /toLocaleString\('it-IT'\)|NumberFormat/.test(readFileSync(new URL('../' + f, import.meta.url), 'utf8')));
  ok('nessun numero formattato con Intl nelle schermate', sorgenti.length === 0, sorgenti.join(', '));

  const S = await import('../js/services/stipendiService.js');
  const FS = await import('../js/services/fiscoService.js');
  state.stipendi = PROVA.stipendi;
  // regressione: Fisco diceva "tornati col 730" (rimborsi in busta) e Dichiarazioni
  // "trattenuto più del dovuto" (credito IRPEF): due numeri diversi per la stessa cosa
  const s = S.saldoDichiarazioni();
  const inBusta = PROVA.stipendi.reduce((t, b) => t + (b.rimborso_730 || 0), 0);
  ok('rimborsato dai 730 = arrivato in busta + in arrivo', Math.abs(s.rimborsatoTotale - (inBusta + s.inArrivo)) < 0.01,
    `${s.rimborsatoTotale} vs ${inBusta} + ${s.inArrivo}`);
  ok('Fisco e Dichiarazioni contano lo stesso rimborso', Math.abs(S.fiscoTotale().rimborso - s.incassato) < 0.01);
  const r22 = S.rimborsoDi(2022);
  ok('rimborso di un 730: previsto, arrivato, quando', r22.previsto > 0 && !r22.inArrivo && r22.arrivo.anno === 2023 && r22.arrivo.mese === 7,
    JSON.stringify(r22));
  ok('rimborso = credito IRPEF + addizionali e acconti', Math.abs(r22.credito + r22.altro - r22.previsto) < 0.01);
  const ultimo = DICHIARAZIONI[DICHIARAZIONI.length - 1];
  const senzaArrivo = PROVA.stipendi.filter(b => b.rimborso_730_anno !== ultimo.anno);
  state.stipendi = senzaArrivo;
  ok('rimborso non ancora in busta: in arrivo', S.rimborsoDi(ultimo.anno).inArrivo && S.rimborsoAtteso()?.anno === ultimo.anno);
  ok('...e il totale lo dice', S.saldoDichiarazioni().inArrivo === S.rimborsoDi(ultimo.anno).residuo);
  state.stipendi = PROVA.stipendi;
  ok('anno senza 730: nessun rimborso', S.rimborsoDi(2030) === null);

  // una tabella sola, per anno d'imposta
  const st = S.storicoFiscale();
  ok('storico: anni dal più recente, 730 e buste insieme', st[0].anno > st[st.length - 1].anno
    && st.some(a => a.impostaDovuta != null) && st.some(a => a.impostaDovuta == null));
  ok('storico: trattenuto = somma delle voci', st.filter(a => a.voci).every(a =>
    Math.abs(Object.values(a.voci).reduce((t, v) => t + v, 0) - a.trattenuto) < 0.01));

  // il prospetto di un 730 torna dall'inizio alla fine
  for (const d of DICHIARAZIONI) {
    const p = FS.prospetto730(d.anno);
    const v = (k) => p.righe.find(r => r.k === k)?.val || 0;
    ok(`${d.anno}: complessivo − deduzioni = imponibile`, Math.abs(v('complessivo') + v('deduzioni') - v('imponibile')) < 1);
    ok(`${d.anno}: lorda − detrazioni = netta`, Math.abs(v('lorda') + v('detrazioni') - v('netta')) < 1);
    ok(`${d.anno}: netta − ritenute = saldo`, Math.abs(Math.abs(v('netta') + v('ritenute')) - v('saldo')) < 1);
    const det = p.righe.find(r => r.k === 'detrazioni');
    ok(`${d.anno}: le voci delle detrazioni fanno il totale`, Math.abs(det.voci.reduce((t, x) => t + x.val, 0) + det.val) < 1);
  }
  ok('prospetto di un anno senza 730: nessuno', FS.prospetto730(2030) === null);

  // regressione: "rata 10 di 10" attaccato all'importo — la classe .r esisteva solo dentro .ybody
  const fisco = readFileSync(new URL('../js/components/fisco.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  ok('rate attese su righe a due colonne', fisco.includes('class="fx-rata"') && /\.fx-rata\{display:flex/.test(css));
  ok('niente stili statici nelle pagine Fisco', !/style="(?![^"]*\$\{)/.test(fisco));
  ok('un solo rosso fra le imposte', S.VOCI_IMPOSTE.filter(v => /^(var\(--g-rosso\)|#E2001A)$/i.test(v.colore)).length === 1);
}

console.log('\nfondo pensione: la deduzione in un posto solo (3.69)');
{
  const { readdirSync: rd } = await import('node:fs');
  const dir = new URL('../js/components/', import.meta.url);
  const conBarra = rd(dir).filter(f => f.endsWith('.js') && readFileSync(new URL(f, dir), 'utf8').includes('class="dedtrack"'));
  ok('la barra della deduzione e\' disegnata in una sola pagina', conBarra.length === 1 && conBarra[0] === 'deduzione.js', conBarra.join(','));
  const nav = await import('../js/core/navigazione.js');
  const madre = nav.genitoreDi('deduzione', { anno: '2026' });
  ok('Deduzione e\' figlia del Fisco', (madre?.name || madre) === 'fisco', JSON.stringify(madre));
  const fisco = readFileSync(new URL('fisco.js', dir), 'utf8');
  ok('la card del Fisco non dipende piu\' dallo spazio residuo', !/\$\{fondo && fondo\.spazio > 0 \? `\s*<div class="section-lbl">/.test(fisco));
}

console.log('\nprossimo 730 e fondo pensione entro dicembre (3.68)');
{
  // Regressione: le etichette sotto la barra della deduzione si attaccavano ("…€con recupero").
  const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  const dedscale = css.match(/\.dedscale\{[^}]*\}/)?.[0] || '';
  ok('barra deduzione: etichette distanziate', /gap:\s*\d+px/.test(dedscale));
}
{
  const D = await import('../js/core/dichiarazioni.js');
  const F = await import('../js/services/fiscoService.js');
  const S = await import('../js/services/stipendiService.js');
  // regressione: dal 2026 il secondo scaglione e' al 33% (legge di bilancio 2026); l'app
  // usava ancora il 35%
  ok('2026: secondo scaglione al 33%', D.scaglioniDi(2026)[1][1] === 0.33 && D.scaglioniDi(2025)[1][1] === 0.35);
  ok('40.000 nel 2026 = 10.400, nel 2025 = 10.640', vicino(D.irpefPerScaglioni(40000, 2026), 10400, 0.01)
    && vicino(D.irpefPerScaglioni(40000, 2025), 10640, 0.01));
  ok('aliquota marginale dagli scaglioni dell\'anno', D.aliquotaMarginale(40000, 2026) === 33
    && D.aliquotaMarginale(40000, 2025) === 35 && D.aliquotaMarginale(60000, 2026) === 43 && D.aliquotaMarginale(20000, 2026) === 23);
  const fs = readFileSync(new URL('../js/services/fiscoService.js', import.meta.url), 'utf8');
  ok('una sola tabella degli scaglioni (niente copia in fiscoService)', !/\[\[15000, ?23\]|\[\[28000, ?23\]/.test(fs));

  // detrazione per lavoro dipendente (art. 13 TUIR)
  const dl = D.detrazioneLavoroDipendente;
  ok('detrazione: fino a 15.000', dl(10000, 2024) === 1955 && dl(10000, 2023) === 1880);
  ok('detrazione: 28.000-50.000', vicino(dl(45000, 2024), 1910 * 5000 / 22000, 0.01));
  ok('detrazione: +65 fra 25.000 e 35.000 fino al 2024', vicino(dl(30000, 2023), 1910 * 20000 / 22000 + 65, 0.01));
  ok('detrazione: ulteriore del cuneo dal 2025', vicino(dl(35000, 2025), 1910 * 15000 / 22000 + 625, 0.01)
    && vicino(dl(25000, 2025), 1910 + 1190 * 3000 / 13000 + 1000, 0.01));
  ok('detrazione: oltre 50.000 zero', dl(60000, 2025) === 0);
  ok('detrazione: prima del 2022 nessuna stima', dl(30000, 2021) === null);

  // risparmio esatto di una deduzione, anche a cavallo di uno scaglione
  ok('deduzione a cavallo fra 43% e 33%', vicino(F.risparmioDeduzione(52000, 3000, 2026), 2000 * 0.43 + 1000 * 0.33, 0.01));

  // la stima del 730 confrontata coi 730 (di prova): torna, a meno degli oneri al 19%
  // che per scelta non stima (spese mediche rimborsate, interessi non detraibili)
  state.stipendi = PROVA.stipendi; state.movimenti = []; state.conti = []; state.strumenti = [];
  for (const d of DICHIARAZIONI) {
    const st = F.stima730(d.anno, { ancheDichiarato: true });
    const vero = d.ritenute - d.impostaNetta, stimato = st.credito ? st.saldo : -st.saldo;
    ok(`${d.anno}: stima = 730 vero meno gli oneri al 19%`, Math.abs(stimato - (vero - d.detr.oneri)) < 60,
      `stima ${stimato} vero ${vero} oneri ${d.detr.oneri}`);
  }
  ok('anno gia\' dichiarato: nessuna stima', F.stima730(DICHIARAZIONI[0].anno) === null);
  const a25 = PROVA.stipendi.filter(b => b.anno === 2025);
  const senzaDic = F.stima730(2025, { ancheDichiarato: true, buste: a25.filter(b => b.mese <= 11) });
  ok('dicembre e tredicesima mancanti: stimati', senzaDic && senzaDic.mesiMancanti === 1 && senzaDic.tredicesimaStimata === 1);
  ok('busta senza imponibile: nessuna stima', F.stima730(2025, { ancheDichiarato: true,
    buste: a25.map((b, i) => i === 0 ? { ...b, imponibile_irpef: null } : b) }) === null);

  // regressione: con la tredicesima in busta a parte, dicembre sembrava gia' arrivato e
  // il margine del fondo contava una mensilita' di contributi in piu'
  const busta = (mese, extra = {}) => ({ id: `2030-${mese}`, anno: 2030, mese, cometa_dipendente: 100, cometa_azienda: 50,
    tfr_a_fondo_pensione: 0, imponibile_irpef: 3000, irpef_netta: 800, ...extra });
  state.stipendi = [...Array.from({ length: 11 }, (_, i) => busta(i + 1)),
    busta(12, { id: '2030-12-13', tipo: 'tredicesima', cometa_dipendente: 0, cometa_azienda: 0 })];
  const r30 = S.plafondFondo(2030).riga;
  ok('tredicesima a parte: dicembre ancora da stimare', r30.mesiMancanti === 1 && r30.daBusteMancanti === 150, JSON.stringify({ m: r30.mesiMancanti, d: r30.daBusteMancanti }));
  ok('margine = tetto − dedotto − dicembre', r30.nonUsatoStimato === 5300 - 1650 - 150, `${r30.nonUsatoStimato}`);
  const f30 = F.fondoEntroDicembre(2030);
  ok('fondo entro dicembre: spazio e IRPEF risparmiata', f30.spazio === 3500 && f30.conRecupero === false
    && vicino(f30.risparmio, F.risparmioDeduzione(F.stima730(2030).imponibile, 3500, 2030), 0.01), JSON.stringify(f30));
  state.stipendi = PROVA.stipendi;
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
  const visti = new Set(), coda = ['js/app.js', 'js/core/aspettoAvvio.js', 'js/core/salvagente.js'].map(f => new URL(f, radice).href);   // i tre di index.html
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

console.log('\nconfronto con l\'anno prima a parita\' di calendario (3.71)');
{
  const MS = await import('../js/services/movimentiService.js');
  const mv = (id, data, imp, macro = 'Casa') => ({ id, data, annomese: data.slice(0, 7), tipo: 'spesa', imp, tag: [], macro, cat: 'X', sub: '' });
  const prima = state.movimenti;
  // dati da aprile 2023; 2024 e 2025 interi (100 al mese); 2026 fino a marzo (100 al mese)
  const lista = [mv('p', '2023-04-10', 100)];
  for (const a of [2024, 2025]) for (let m = 1; m <= 12; m++) lista.push(mv(`${a}-${m}`, `${a}-${String(m).padStart(2, '0')}-15`, 100));
  for (let m = 1; m <= 3; m++) lista.push(mv(`26-${m}`, `2026-0${m}-15`, 100));
  lista.push(mv('fut', '2026-03-31', 999));   // dopo "oggi": fuori dal tratto
  state.movimenti = lista;
  const spese = (m) => m.tipo === 'spesa';
  // Regressione: Analisi › Anno confrontava gennaio-marzo 2026 con TUTTO il 2025 (-75%).
  const c = MS.confrontoAnnoPrima(spese, '2026', '2026-03-20');
  ok('anno in corso contro lo stesso tratto dell\'anno prima: 0%, non -75%', c.pct === 0 && c.cur === 300 && c.prec === 300 && c.parziale, JSON.stringify(c));
  ok('anno chiuso contro anno chiuso', MS.confrontoAnnoPrima(spese, '2025', '2026-03-20').pct === 0);
  ok('primo anno partito ad aprile: incompleto', MS.annoIncompleto('2023') === '2023-04' && MS.annoIncompleto('2024') === null);
  ok('contro un anno incompleto niente percentuale', MS.confrontoAnnoPrima(spese, '2024', '2026-03-20').pct === null);
  ok('il primo anno non ha un anno prima', MS.confrontoAnnoPrima(spese, '2023', '2026-03-20').pct === null);
  ok('filtro per categoria', MS.confrontoAnnoPrima(m => m.macro === 'Viaggi', '2025', '2026-03-20').pct === null);
  state.movimenti = prima;
}

console.log('\ntag: elenco con lo speso e viaggi a confronto (3.72)');
{
  const TS = await import('../js/services/tagService.js');
  const prima = { m: state.movimenti, r: state.ricorrenti, t: state.tag };
  const sp = (id, data, imp, macro, cat, tag) => ({ id, data, annomese: data.slice(0, 7), tipo: 'spesa', imp, macro, cat, sub: '', tag });
  state.ricorrenti = []; state.tag = [];
  state.movimenti = [
    sp('a1', '2025-06-01', 400, 'Viaggi', 'Voli', ['Isola']), sp('a2', '2025-06-03', 600, 'Viaggi', 'Hotel', ['Isola']),
    sp('a3', '2025-06-04', 100, 'Tempo Libero', 'Ristoranti', ['Isola']),
    sp('b1', '2026-08-01', 300, 'Viaggi', 'Voli', ['Lago']), sp('b2', '2026-08-02', 50, 'Svago', 'Bar', ['Lago']),
    sp('c1', '2026-01-10', 90, 'Salute', 'Sport', ['Corso']), sp('c2', '2026-02-10', 90, 'Salute', 'Sport', ['Corso']),
    { ...sp('d1', '2026-03-01', 999, 'Viaggi', 'Voli', ['una tantum']) },
  ];
  const el = TS.elencoTag();
  const isola = el.find(t => t.nome === 'Isola');
  ok('elenco: speso, primo e ultimo del tag', isola.speso === 1100 && isola.primo === '2025-06-01' && isola.ultimo === '2025-06-04', JSON.stringify(isola));
  const vg = TS.viaggiAConfronto();
  ok('viaggi: solo i tag con almeno meta\' delle spese in Viaggi, mai "una tantum"', vg.viaggi.map(v => v.nome).join(',') === 'Lago,Isola', vg.viaggi.map(v => v.nome).join(','));
  const cr = vg.viaggi.find(v => v.nome === 'Isola');
  ok('viaggi: voce = categoria dentro Viaggi, macro fuori', cr.segmenti.some(x => x.voce === 'Hotel' && x.val === 600) && cr.segmenti.some(x => x.voce === 'Tempo Libero'));
  ok('viaggi: al massimo 4 voci colorate + Altro', vg.voci.length <= 5 && vg.voci.slice(0, -1).every(v => v !== 'Altro'));
  const tanti = TS.viaggiAConfronto(1);
  ok('viaggi: limite sul numero, dai piu\' recenti', tanti.viaggi.length === 1 && tanti.viaggi[0].nome === 'Lago');
  state.movimenti = prima.m; state.ricorrenti = prima.r; state.tag = prima.t;
  const nav = await import('../js/core/navigazione.js');
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  ok('una sola pagina dei tag: niente rotta #/tag', !/registerRoute\('tag'/.test(app) && nav.genitoreDi('tag')?.name !== 'impostazioni');
}

console.log('\npanieri: anni, una tantum, voci (3.73)');
{
  const PS = await import('../js/services/panieriService.js');
  const prima = state.movimenti;
  const sp = (id, data, imp, macro, cat, tag = []) => ({ id, data, annomese: data.slice(0, 7), tipo: 'spesa', imp, macro, cat, sub: '', tag });
  state.movimenti = [sp('x0', '2023-05-01', 10, 'Altro', 'Varie')];   // i dati partono a maggio 2023
  for (const a of [2023, 2024, 2025]) for (let m = 5; m <= 12; m++) state.movimenti.push(sp(`c${a}${m}`, `${a}-${String(m).padStart(2, '0')}-10`, 100, 'Trasporti', 'Carburante'));
  for (const a of [2024, 2025]) for (let m = 1; m <= 4; m++) state.movimenti.push(sp(`d${a}${m}`, `${a}-0${m}-10`, 100, 'Trasporti', 'Carburante'));
  state.movimenti.push(sp('auto', '2025-07-20', 15000, 'Trasporti', 'Auto', ['una tantum']));
  state.movimenti.push(sp('fut', '2027-01-10', 500, 'Trasporti', 'Carburante'));
  const voci = [{ macro: 'Trasporti', cat: 'Carburante' }, { macro: 'Trasporti', cat: 'Auto' }, { macro: 'Assicurazioni', cat: 'Trasporti' }];
  const r = PS.analisiPaniere(voci, '2026-06-30');
  ok('panieri: niente anni futuri', r.anni.every(a => a.anno <= '2026'), r.anni.map(a => a.anno).join(','));
  const a23 = r.anni.find(a => a.anno === '2023'), a24 = r.anni.find(a => a.anno === '2024'), a25 = r.anni.find(a => a.anno === '2025');
  ok('panieri: il primo anno parziale e\' segnato e non ha percentuale', a23.incompleto === '2023-05' && a23.confronto.pct === null && a24.confronto.pct === null);
  // Regressione: l'una tantum faceva sembrare un rincaro (+1250%) l'anno dell'auto
  ok('panieri: il confronto lascia fuori le una tantum', a25.confronto.pct === 0 && a25.unaTantum === 15000 && a25.tot === 16200, JSON.stringify(a25.confronto));
  ok('panieri: una tantum in un segmento suo', r.segmenti.some(sg => sg.k === 'ut') && a25.valori.ut === 15000);
  ok('panieri: nome breve, percorso intero se ambiguo', PS.nomeBreve(voci[0], voci) === 'Carburante' && PS.nomeBreve(voci[2], voci) === 'Assicurazioni › Trasporti');
  const tante = Array.from({ length: 6 }, (_, i) => ({ macro: 'M' + i }));
  state.movimenti = tante.map((v, i) => sp('t' + i, '2025-03-01', 10 * (i + 1), v.macro, 'x'));
  const r2 = PS.analisiPaniere(tante, '2026-06-30');
  ok('panieri: al massimo 4 voci colorate, il resto in Altro', r2.segmenti.length === 5 && r2.segmenti[4].k === 'altro' && r2.segmenti[0].nome === 'M5');
  ok('panieri: voci dell\'anno dalla piu\' pesante con la quota', PS.vociPaniereAnno(tante, '2025')[0].nome === 'M5' && PS.vociPaniereAnno(tante, '2025')[0].pct === 29);
  state.movimenti = prima;
}

console.log('\nanni futuri fuori da Bilancio e Analisi (3.74)');
{
  const MS = await import('../js/services/movimentiService.js');
  const BS = await import('../js/services/bilancioService.js');
  const { todayISO } = await import('../js/core/utils.js');
  const prima = { m: state.movimenti, mu: state.mutuo };
  const Y = Number(todayISO().slice(0, 4));
  const mv = (id, data, tipo, imp) => ({ id, data, annomese: data.slice(0, 7), tipo, imp, tag: [], macro: 'Casa', cat: 'X', sub: '' });
  state.mutuo = null;
  state.movimenti = [mv('a', `${Y - 1}-03-01`, 'entrata', 1000), mv('b', `${Y - 1}-03-02`, 'spesa', 400),
    mv('c', `${Y}-01-05`, 'spesa', 100), mv('f', `${Y + 1}-02-01`, 'spesa', 59)];
  // Regressione: una spesa gia' datata l'anno prossimo creava un "anno" nel Bilancio
  ok('Bilancio: nessuna riga per l\'anno prossimo', BS.bilancioAnnuale().every(r => Number(r.anno) <= Y), BS.bilancioAnnuale().map(r => r.anno).join(','));
  ok('Bilancio: gli anni completi non contano il futuro', BS.bilancioComplessivo().al === String(Y - 1) && BS.bilancioComplessivo().anni === 1);
  ok('spese per anno: niente anno futuro', MS.spesePerAnno().every(d => Number(d.anno) <= Y));
  ok('anno futuro', MS.eAnnoFuturo(Y + 1) && !MS.eAnnoFuturo(Y));
  state.movimenti = prima.m; state.mutuo = prima.mu;
}

console.log('\nrighe dei movimenti (3.75)');
{
  const MS = await import('../js/services/movimentiService.js');
  const S = (m) => MS.sottotitoloMovimento(m, 'Conto A');
  ok('riga: solo la categoria se il conto e\' il principale', S({ tipo: 'spesa', macro: 'Casa', cat: 'Luce', conto: 'Conto A' }) === 'Luce');
  ok('riga: il conto se e\' un altro', S({ tipo: 'spesa', macro: 'Casa', cat: 'Luce', conto: 'Carta B' }) === 'Luce · Carta B');
  ok('riga: categoria › sottocategoria', S({ tipo: 'spesa', macro: 'Casa', cat: 'Spesa', sub: 'Super', conto: 'Conto A' }) === 'Spesa › Super');
  ok('riga: la macro se manca la categoria', S({ tipo: 'spesa', macro: 'Casa', cat: '', conto: 'Conto A' }) === 'Casa');
  ok('riga: trasferimento da → a', S({ tipo: 'trasferimento', conto: 'Conto A', contoDest: 'Risparmio' }) === 'Conto A → Risparmio');
}

console.log('\nConti: conti a zero a parte (3.76)');
{
  const CS = await import('../js/services/contiService.js');
  const prima = { c: state.conti, m: state.movimenti };
  state.movimenti = [];
  const conti = [
    { id: 'z1', nome: 'Pieno', tipo: 'liquidita', saldo_iniziale: 120, data_saldo: '2025-01-01' },
    { id: 'z2', nome: 'Vuoto', tipo: 'liquidita', saldo_iniziale: 0, data_saldo: '2025-01-01' },
    { id: 'z3', nome: 'Quasi', tipo: 'liquidita', saldo_iniziale: 0.004, data_saldo: '2025-01-01' },
  ];
  state.conti = conti;
  const { conSaldo, aZero } = CS.dividiContiPerSaldo(conti);
  ok('Conti: il conto con saldo resta in elenco', conSaldo.map(c => c.id).join() === 'z1');
  ok('Conti: i conti a zero vanno nella riga chiusa', aZero.map(c => c.id).join() === 'z2,z3');
  state.conti = prima.c; state.movimenti = prima.m;
}

console.log('\nPatrimonio senza bottoni doppi (3.77)');
{
  const src = readFileSync(new URL('../js/components/patrimonio.js', import.meta.url), 'utf8');
  ok('Patrimonio: niente sezione "Sezioni" in fondo', !src.includes('<span>Sezioni</span>'));
  ok('Patrimonio: i debiti portano a Mutuo e Finanziamenti', src.includes("vai: 'mutuo'") && src.includes("vai: 'finanziamenti'"));
  ok('Patrimonio: da Investimenti si arriva alla sua pagina', src.includes('data-go="investimenti"'));
}

console.log('\nRicorrenti: prossima data, rate e costo annuo (3.78)');
{
  const RS = await import('../js/services/ricorrentiService.js');
  const U = await import('../js/core/utils.js');
  const prima = { r: state.ricorrenti, f: state.finanziamenti, mu: state.mutuo, e: state.eventiMutuo };
  ok('data breve "28 dic"', U.fmtGiornoMese('2026-12-28') === '28 dic');
  ok('mese e anno "ago 2027"', U.fmtMeseAnno('2027-08-15') === 'ago 2027');
  const abb = { id: 'r1', tipo: 'spesa', frequenza: 'mensile', imp: 10, prossima: '2027-01-05' };
  const sett = { id: 'r2', tipo: 'spesa', frequenza: 'settimanale', imp: 2, prossima: '2027-01-05' };
  const ann = { id: 'r3', tipo: 'spesa', frequenza: 'annuale', imp: 50, prossima: '2027-03-01' };
  const rataFin = { id: 'r4', tipo: 'spesa', frequenza: 'mensile', imp: 100, origineMutuo: 'fin-x', prossima: '2027-01-10' };
  const pac = { id: 'r5', tipo: 'trasferimento', frequenza: 'mensile', imp: 200 };
  ok('costo annuo per frequenza', RS.costoAnnuo(abb) === 120 && RS.costoAnnuo(sett) === 104 && RS.costoAnnuo(ann) === 50);
  ok('abbonamenti in un anno: senza rate dei prestiti ne\' trasferimenti', RS.costoAnnuoAbbonamenti([abb, sett, ann, rataFin, pac]) === 274);
  ok('ricorrenza senza fine: solo la prossima data', JSON.stringify(RS.infoRicorrenza(abb)) === JSON.stringify({ prossima: '2027-01-05', rata: null, fino: null }));
  const cont = { ...abb, fineTipo: 'conteggio', fineConteggio: 12, generati: 3 };
  ok('ricorrenza a numero di volte: rata 4 di 12', RS.infoRicorrenza(cont).rata.n === 4 && RS.infoRicorrenza(cont).rata.di === 12);
  ok('ricorrenza con data di fine', RS.infoRicorrenza({ ...abb, fineTipo: 'data', fineData: '2027-08-01' }).fino === '2027-08-01');
  const anno = Number(U.todayISO().slice(0, 4));
  state.mutuo = null; state.eventiMutuo = [];
  state.finanziamenti = [{ id: 'fin-x', nome: 'Prova', importo_iniziale: 2000, tasso: 0, rata: 100, durata_mesi: 20, data_inizio: `${anno - 1}-01-10`, giorno_addebito: 10 }];
  const inf = RS.infoRicorrenza(rataFin);
  ok('rata di un finanziamento: numero dal piano e fine', inf.rata && inf.rata.di === 20 && inf.rata.n >= 1 && inf.rata.n <= 20 && !!inf.fino, JSON.stringify(inf));
  state.ricorrenti = prima.r; state.finanziamenti = prima.f; state.mutuo = prima.mu; state.eventiMutuo = prima.e;
}

console.log('\nMutuo: interessi ed estinzione simulata (3.79)');
{
  const PS = await import('../js/services/prestitiService.js');
  const U = await import('../js/core/utils.js');
  const anno = Number(U.todayISO().slice(0, 4));
  // prestito inventato: 12.000 al 3% in 120 rate, partito 3 anni fa
  const p = { importo_iniziale: 12000, tasso: 3, durata_mesi: 120, rata: 115.87, data_inizio: `${anno - 3}-01-15` };
  const piano = PS.calcolaPiano(p, []);
  const tot = piano.reduce((t, r) => t + r.quotaInteressi, 0);
  const i = PS.interessiPrestito(p, []);
  ok('interessi: pagati + da pagare = totale del piano', Math.abs(i.pagati + i.residui - tot) < 0.05 && i.pagati > 0 && i.residui > 0);
  const oggi = U.todayISO();
  const sim = PS.simulaEstinzione(p, [], 2000, oggi);
  ok('estinzione: risparmia interessi e accorcia', sim.risparmioInteressi > 0 && sim.mesiPrima > 0 && sim.fineDopo < piano[piano.length - 1].data, JSON.stringify(sim));
  const dopo = PS.calcolaPiano(p, [{ tipo: 'estinzione_parziale', data: oggi, importo: 2000 }]);
  ok('estinzione: coerente col piano ricalcolato', sim.mesiPrima === piano.length - dopo.length);
  const tutto = PS.simulaEstinzione(p, [], 1e6, oggi);
  ok('estinzione totale: niente interessi futuri', Math.abs(tutto.risparmioInteressi - i.residui) < 5);
  ok('estinzione senza importo: nessun esito', PS.simulaEstinzione(p, [], 0) === null && PS.simulaEstinzione(p, [], NaN) === null);
}

console.log('\nEnergia: didascalie brevi (3.80)');
{
  const src = readFileSync(new URL('../js/components/energia.js', import.meta.url), 'utf8');
  const note = [...src.matchAll(/eprice-note[^>]*>([^<]*)</g)].map(m => m[1]);
  const testi = [...src.matchAll(/'(€\/kWh[^']*)'/g)].map(m => m[1]);
  ok('Energia: niente didascalie lunghe sul prezzo', !src.includes('dipende dal fornitore') && !src.includes('bolletta ÷ kWh'));
  ok('Energia: etichette del prezzo corte', testi.length >= 2 && testi.every(t => t.length <= 28) && note.filter(t => !t.startsWith('$')).every(t => t.length <= 40), JSON.stringify(testi));
}

console.log('\nAnalisi › Confronta (3.81)');
{
  const CS = await import('../js/services/confrontoService.js');
  const prima = { m: state.movimenti, n: state.natura };
  const sp = (id, data, imp, macro, cat, tag = []) => ({ id, data, annomese: data.slice(0, 7), tipo: 'spesa', imp, macro, cat, sub: '', tag });
  state.natura = {};
  state.movimenti = [
    // Svago: stesse volte, piu' cari
    sp('a1', '2024-02-01', 20, 'Svago', 'Cinema'), sp('a2', '2024-05-01', 20, 'Svago', 'Cinema'),
    sp('b1', '2026-02-01', 40, 'Svago', 'Cinema'), sp('b2', '2026-05-01', 40, 'Svago', 'Cinema'),
    // Casa: piu' spesso, meno cari
    sp('a3', '2024-03-01', 100, 'Casa', 'Oggetti'),
    sp('b3', '2026-03-01', 20, 'Casa', 'Oggetti'), sp('b4', '2026-03-02', 20, 'Casa', 'Oggetti'), sp('b5', '2026-03-03', 20, 'Casa', 'Oggetti'),
    // sparita e nuova
    sp('a4', '2024-04-01', 300, 'Casa', 'Mobili'), sp('b6', '2026-04-01', 50, 'Sport', 'Palestra'),
    // una tantum: fuori dal confronto
    sp('b7', '2026-04-02', 5000, 'Trasporti', 'Auto', ['una tantum']),
    // dopo lo stesso giorno: fuori quando l'anno in corso e' tagliato
    sp('a5', '2024-11-20', 999, 'Svago', 'Cinema'),
  ];
  const oggi = '2026-06-30';
  const P = CS.periodiConfronto('anni', ['2024', '2026'], oggi), [A, B] = P;
  ok('confronta: anni tagliati allo stesso giorno se uno e\' l\'anno in corso', A.a === '2024-06-30' && B.a === '2026-06-30' && A.da === '2024-01-01');
  const intero = CS.periodiConfronto('anni', ['2023', '2024'], oggi);
  ok('confronta: anni passati interi', intero[0].a === '2023-12-31' && intero[1].a === '2024-12-31');
  const r = CS.confrontoAbitudini(P);
  const c = (cat) => r.categorie.find(x => x.cat === cat);
  ok('confronta: una tantum e giorni dopo il taglio esclusi', r.tot.join() === '440,190', r.tot.join());
  ok('confronta: piu\' cari', c('Cinema').motivo === 'più cari' && c('Cinema').media[1] === 40 && c('Cinema').n[1] === 2);
  ok('confronta: piu\' spesso, meno cari', c('Oggetti').motivo === 'più spesso, meno cari');
  ok('confronta: sparita e nuova', c('Mobili').motivo === 'sparita' && c('Palestra').motivo === 'nuova');
  ok('confronta: in ordine di differenza', r.categorie[0].cat === 'Mobili');
  ok('confronta: composizione con colori fissi', r.composizione[0].colore === '#338ced' && r.composizione.reduce((t, s) => t + s.tot[1], 0) === 190);
  ok('confronta: motivo "meno spesso"', CS.motivoCambio({ nA: 10, nB: 5, mediaA: 10, mediaB: 11 }) === 'meno spesso');
  ok('confronta: motivo "quasi uguale"', CS.motivoCambio({ nA: 10, nB: 10, mediaA: 10, mediaB: 10.5 }) === 'quasi uguale');
  // 3.98: entrate, riepilogo, mesi, dettaglio
  ok('confronta: salite e scese col loro totale', r.salite.tot === 90 && r.scese.tot === -340 && r.salite.voci.every(x => x.diff > 0), `${r.salite.tot} ${r.scese.tot}`);
  const en = (id, data, imp, cat, tag = []) => ({ ...sp(id, data, imp, 'Entrate', cat, tag), tipo: 'entrata' });
  state.movimenti.push(en('e1', '2024-01-27', 1000, 'Stipendio'), en('e2', '2026-01-27', 1500, 'Stipendio'), en('e3', '2026-02-10', 50, 'Rimborsi'),
    en('e4', '2026-03-10', 700, 'Regali', ['una tantum']));
  const re = CS.confrontoAbitudini(P, 'entrata');
  ok('confronta: entrate per categoria, senza le spese', re.tot.join() === '1000,1550' && re.categorie[0].cat === 'Stipendio' && re.natura === null);
  ok('confronta: entrate, motivo e peso per categoria', re.categorie[0].motivo === 'importi più alti' && re.composizione.map(x => x.nome).join() === 'Stipendio,Rimborsi');
  ok('confronta: le entrate non entrano nelle spese', CS.confrontoAbitudini(P).tot[1] === 190);
  const ri = CS.riepilogoConfronto(P);
  ok('confronta: riepilogo entrate, spese e resto', ri.entrate.join() === '1000,1550' && ri.spese.join() === '440,190' && ri.resta.join() === '560,1360', JSON.stringify(ri));
  ok('confronta: una tantum a parte', ri.unaTantum.entrata.join() === '0,700' && ri.unaTantum.spesa.join() === '0,5000');
  const ms = CS.mesiConfronto(P);
  ok('confronta: mesi fino all\'ultimo in comune, somma uguale al totale', ms.length === 6 && ms.reduce((t, x) => t + x.tot[0], 0) === 440 && ms.reduce((t, x) => t + x.tot[1], 0) === 190);
  const dc = CS.dettaglioConfronto(P, 'spesa', 'Svago', 'Cinema');
  ok('confronta: dettaglio, dal piu\' recente', dc.mov[0].length === 2 && dc.mov[1][0].id === 'b2' && dc.sub[0].diff === 40);
  const m12 = CS.periodiConfronto('12mesi', [], '2026-03-31');
  ok('confronta: 12 mesi contro i 12 prima', m12[1].da === '2025-04-01' && m12[0].da === '2024-04-01' && m12[0].a === '2025-03-31', JSON.stringify(m12));
  const me = CS.periodiConfronto('mese', [], '2026-12-19');
  ok('confronta: mese contro lo stesso tratto dell\'anno prima', me[0].da === '2025-12-01' && me[0].a === '2025-12-19' && me[1].da === '2026-12-01');
  ok('confronta: anni con spese, senza anni futuri', CS.anniConfrontabili(oggi).join() === '2024,2026');
  ok('confronta: periodo prima dei dati = incompleto', CS.periodoIncompleto({ da: '2023-01-01' }, '2024-02-01') && !CS.periodoIncompleto({ da: '2024-03-01' }, '2024-02-01'));
  // 3.99: fino a quattro anni
  const quattro = CS.periodiConfronto('anni', ['2023', '2024', '2025', '2026'], oggi);
  ok('confronta: con l\'anno in corso tutti gli anni si fermano allo stesso giorno', quattro.length === 4 && quattro.every(x => x.a.slice(5) === '06-30'));
  state.movimenti = [
    ...[100, 200, 300, 400].map((v, i) => sp('s' + i, `202${3 + i}-02-01`, v, 'Casa', 'Sale')),
    ...[400, 300, 200, 100].map((v, i) => sp('g' + i, `202${3 + i}-02-01`, v, 'Casa', 'Scende')),
    ...[100, 900, 500, 110].map((v, i) => sp('o' + i, `202${3 + i}-02-01`, v, 'Svago', 'Oscilla')),
    ...[1000, 1010, 1005, 1002].map((v, i) => sp('f' + i, `202${3 + i}-02-01`, v, 'Casa', 'Ferma')),
    sp('mz', '2024-03-01', 70, 'Svago', 'Solo in mezzo'),
  ];
  const r4 = CS.confrontoAbitudini(quattro), nomi = (x) => x.voci.map(v => v.cat).join();
  ok('confronta: quattro anni, un totale per anno', r4.tot.join() === '1600,2480,2005,1612', r4.tot.join());
  ok('confronta: chi sale e chi scende dal primo all\'ultimo anno', nomi(r4.salite) === 'Sale,Ferma' && nomi(r4.scese) === 'Scende', nomi(r4.salite) + ' | ' + nomi(r4.scese));
  ok('confronta: su e giu\' anche per una categoria presente solo in mezzo', nomi(r4.oscillanti) === 'Oscilla,Solo in mezzo', nomi(r4.oscillanti));
  ok('confronta: le tre parti insieme fanno la differenza totale', r4.salite.tot + r4.scese.tot + r4.oscillanti.tot === r4.tot[3] - r4.tot[0]);
  ok('confronta: con due anni niente "su e giu\'"', CS.confrontoAbitudini([quattro[0], quattro[3]]).oscillanti.voci.length === 0);
  ok('confronta: il peso somma al totale di ogni anno', r4.tot.every((v, i) => r4.composizione.reduce((x, y) => x + y.tot[i], 0) === v));
  ok('confronta: da 2 a 4 anni, in ordine', CS.cambiaAnno(['2025', '2026'], '2023').join() === '2023,2025,2026' && CS.cambiaAnno(['2025', '2026'], '2025') === null
    && CS.cambiaAnno(['2023', '2024', '2025', '2026'], '2022') === null && CS.cambiaAnno(['2023', '2024', '2026'], '2024').join() === '2023,2026');
  state.movimenti = prima.m; state.natura = prima.n;
}

console.log('\nNumeri coerenti (3.82)');
{
  const U = await import('../js/core/utils.js');
  const EN = await import('../js/services/energiaService.js');
  const ST = await import('../js/services/stipendiService.js');
  const RI = await import('../js/services/ricorrentiService.js');
  const PA = await import('../js/services/patrimonioService.js');
  const { deltaKpiHTML } = await import('../js/components/shared.js');
  const { costruisciSparkline } = await import('../js/core/sparkline.js');
  const prima = Object.fromEntries(['bollette', 'consumiMensili', 'stipendi', 'movimenti', 'conti', 'snapshot', '_idxContoByNome', '_idxMovByMese'].map(k => [k, state[k]]));

  ok('plurali: 1 bolletta, 5 bollette, 1.234 movimenti',
    U.conta(1, 'bolletta', 'bollette') === '1 bolletta' && U.conta(5, 'bolletta', 'bollette') === '5 bollette' && U.conta(1234, 'movimento', 'movimenti') === '1.234 movimenti');
  const comp = readdirSync(new URL('../js/components/', import.meta.url)).filter(f => f.endsWith('.js'));
  const plurali = comp.flatMap(f => [...readFileSync(new URL(`../js/components/${f}`, import.meta.url), 'utf8')
    .matchAll(/\$\{[\w.]+\} (movimenti|operazioni|voci|bollette|buste|ricorrenze|categorie)\b/g)].map(m => `${f}: ${m[0]}`));
  ok('plurali: nei componenti si passa da conta()', !plurali.length, plurali.join(' | '));

  // bollette bimestrali a cavallo d'anno: 60 € e 100 kWh al mese nel 2024, 120 € e 200 kWh nel 2025
  const b = (id, dal, al, tot, kwh) => ({ id, dal, al, giorni: EN.giorniTra(dal, al), completa: true, totale: tot, kwhTot: kwh, kwhF1: kwh, kwhF2: 0, kwhF3: 0, materia: tot / 2, fornitore: 'Prova' });
  state.consumiMensili = [];
  state.bollette = [
    ...Array.from({ length: 12 }, (_, i) => { const m = String(i + 1).padStart(2, '0'); return b('a' + m, `2024-${m}-01`, `2024-${m}-${new Date(2024, i + 1, 0).getDate()}`, 60, 100); }),
    b('b1', '2025-01-01', '2025-01-31', 120, 200), b('b2', '2025-02-01', '2025-02-28', 120, 200),
  ];
  ok('energia: anno a meta\' contro gli STESSI MESI dell\'anno prima', EN.variazioneAnno('2025', 'spesa') === 100 && EN.variazioneAnno('2025', 'consumo') === 100, String(EN.variazioneAnno('2025', 'spesa')));
  ok('energia: primo anno senza confronto', EN.variazioneAnno('2024', 'spesa') === null);
  state.bollette = [b('c', '2024-12-01', '2025-01-31', 62, 124)];
  ok('energia: bolletta a cavallo divisa fra i due anni', EN.aggregatoAnno('2024').consumo === 62 && EN.aggregatoAnno('2025').consumo === 62 && EN.aggregatoAnno('2024').spesa === 31);
  state.bollette = [b('d', '2025-01-01', '2025-01-31', 23.4, 100)];
  ok('energia: prezzo con tre decimali', EN.aggregatoAnno('2025').eurKwh === 0.234 && EN.kpiBolletta(state.bollette[0]).eurKwh === 0.234);

  // stipendi: dicembre non ancora arrivato
  const busta = (anno, mese, netto, tipo) => ({ id: `${anno}-${mese}${tipo || ''}`, anno, mese, netto, lordo: netto * 1.5, datore: 'Alfa Spa', ...(tipo ? { tipo } : {}) });
  state.stipendi = [...Array.from({ length: 12 }, (_, i) => busta(2024, i + 1, 1000)), busta(2024, 12, 900, 'tredicesima'),
    ...Array.from({ length: 11 }, (_, i) => busta(2025, i + 1, 1050))];
  ok('stipendi: aumento del 5% anche senza la busta di dicembre', ST.variazioneAnno(2025, 'netto') === 5, String(ST.variazioneAnno(2025, 'netto')));
  ok('stipendi: la tredicesima a parte non e\' un mese', ST.aggregatoAnno(2024).mesi === 12);
  ok('variazioni: netto che sale verde, costo che sale rosso, zero neutro',
    deltaKpiHTML(5, '2024', true).includes('bene') && deltaKpiHTML(5, '2024').includes('male') && !/bene|male/.test(deltaKpiHTML(0.2, '2024')) && deltaKpiHTML(null, '2024') === '');

  ok('ricorrenze: 31 gen, 28 feb, 31 mar', RI.prossimaData('2025-01-31', 'mensile', 31) === '2025-02-28' && RI.prossimaData('2025-02-28', 'mensile', 31) === '2025-03-31');
  ok('ricorrenze: il 28 voluto resta 28', RI.prossimaData('2025-02-28', 'mensile', 28) === '2025-03-28');

  // patrimonio: un movimento datato l'anno prossimo non allunga il grafico nel futuro
  const oggi = U.oggiAnnomese(), dopo = `${Number(oggi.slice(0, 4)) + 1}-01`;
  const c = { id: 'c1', nome: 'Prova', tipo: 'corrente', saldo_iniziale: 0 };
  state.conti = [c]; state._idxContoByNome = { Prova: c }; state.snapshot = []; state.stipendi = [];
  state.movimenti = [
    { id: 'm1', data: `${oggi}-01`, annomese: oggi, tipo: 'entrata', imp: 100, conto: 'Prova', tag: [] },
    { id: 'm2', data: `${dopo}-10`, annomese: dopo, tipo: 'spesa', imp: 30, conto: 'Prova', tag: [] }];
  const serie = PA.serieStoricoPatrimonio().punti;
  ok('patrimonio: il grafico finisce col mese in corso', serie.at(-1).annomese === oggi && serie.at(-1).valore === PA.patrimonioNetto(), JSON.stringify(serie));

  ok('grafico: una serie piatta resta visibile', costruisciSparkline([{ label: 'a', valore: 2 }, { label: 'b', valore: 2 }]).svg.includes('class="graf-linea"') && !/stroke="url/.test(readFileSync(new URL('../js/core/sparkline.js', import.meta.url), 'utf8')));
  ok('bisogni: niente anni futuri', readFileSync(new URL('../js/components/bisogni.js', import.meta.url), 'utf8').includes('!eAnnoFuturo('));
  Object.assign(state, prima);
}

console.log('\nRate dei prestiti nel giorno del piano (3.82)');
{
  const src = readFileSync(new URL('../js/services/prestitiService.js', import.meta.url), 'utf8');
  ok('prestiti: la ricorrenza prende la data dal piano', /prossima:.*prossimaDi\(/.test(src));
}

console.log('\nGrafici leggibili (3.83)');
{
  const U = await import('../js/core/utils.js');
  const { costruisciSparkline } = await import('../js/core/sparkline.js');
  const EN = await import('../js/services/energiaService.js');
  ok('importi corti: 940, 2,4k, 2k, 34k, 1,2M, -1,5k', [940, 2399, 2000, 33877, 1.2e6].map(U.fmtCorto).join(' ') === '940 2,4k 2k 34k 1,2M' && /^[-−]1,5k$/.test(U.fmtCorto(-1500)), [940, 2399, 2000, 33877, 1.2e6].map(U.fmtCorto).join(' '));
  ok('importi corti: 999,7 e 9.980 non diventano "1000" o "10,0k"', U.fmtCorto(999.7) === '1k' && U.fmtCorto(9980) === '10k', U.fmtCorto(999.7) + ' ' + U.fmtCorto(9980));
  // un gradino: la curva non deve mai uscire dal minimo e dal massimo dei dati
  const { svg, dataAttr } = costruisciSparkline([0, 0, 0, 100, 100, 100].map((v, i) => ({ label: String(i), valore: v })), { vh: 150, padTop: 16, padBot: 30, scala: true });
  const linea = svg.match(/<path d="(M[^"]+)" fill="none"/)[1];
  const ys = [...linea.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(m => Number(m[2]));
  ok('curva: nessuna gobba fuori dai dati', Math.min(...ys) >= 15.9 && Math.max(...ys) <= 120.1, `${Math.min(...ys)} ${Math.max(...ys)}`);
  ok('scala: massimo e minimo scritti, tocco allineato', svg.includes('>100</text>') && svg.includes('>0</text>') && dataAttr.includes('data-sx="40"'));
  ok('voci di costo: tutte tinte diverse, uguali nella singola bolletta', new Set(EN.VOCI_COSTO.map(v => v.colore)).size === EN.VOCI_COSTO.length
    && EN.composizioneBolletta({ totale: 10, materia: 5, iva: 5 })[1].colore === EN.VOCI_COSTO.find(v => v.k === 'iva').colore);
  const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  const comp = readdirSync(new URL('../js/components/', import.meta.url)).map(f => readFileSync(new URL(`../js/components/${f}`, import.meta.url), 'utf8')).join('\n');
  const piccoli = [...(css + comp).matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map(m => Number(m[1])).filter(n => n < 11);
  ok('nessun testo sotto gli 11px, grafici compresi', !piccoli.length, piccoli.join());
}

console.log('\nUso col dito (3.84)');
{
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  ok('si puo\' ingrandire con due dita', !/user-scalable=no|maximum-scale/.test(html));
  const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  const campi = [...css.matchAll(/^([^\n{]*(?:sheet-input|\.bp-in|\.fld|\.ffld|\.fdate|searchbar input)[^\n{]*)\{([^}]*)\}/gm)]
    .map(m => [m[1], (m[2].match(/font-size:([\d.]+)px/) || [])[1]]).filter(([sel, f]) => f && Number(f) < 16 && !/label$/.test(sel.trim()));
  ok('campi a 16px: iOS non ingrandisce la pagina scrivendo', !campi.length, JSON.stringify(campi));
}


console.log('\nIcone (3.85)');
{
  const { ICONA_MACRO, iconaMacro, UI_SVG } = await import('../js/core/icons.js');
  const pari = new Set(['casa', 'fisco', 'investimento']); // stesso significato della macro
  const viste = new Map(), doppie = [];
  for (const [k, v] of [...Object.entries(ICONA_MACRO), ...Object.entries(UI_SVG).filter(([n]) => !pari.has(n))]) {
    if (viste.has(v)) doppie.push(`${k}=${viste.get(v)}`);
    viste.set(v, k);
  }
  ok('nessuna voce diversa condivide lo stesso disegno', !doppie.length, doppie.join());
  const disegno = (nome) => Object.keys(ICONA_MACRO).find(k => iconaMacro(nome).endsWith(ICONA_MACRO[k].slice(4)));
  ok('una macro dal nome simile trova la sua icona, le altre i tre puntini', disegno('Cibo e bevande') === 'Cibo'
    && disegno('Palestra') === 'Sport' && disegno('Qualcosa') === 'Altro' && disegno('') === 'Altro');
}

console.log('\nScritte e coerenza (3.86)');
{
  const U = await import('../js/core/utils.js');
  const { leggiImporto } = await import('../js/components/operazioniInvestimento.js');
  ok('meno vero ovunque, mai il trattino', U.fmtEUR(-5) === '−5,00\u00a0€' && U.fmtPct(-3.2) === '−3,2%' && U.fmtVar(-8) === '−8%' && U.fmtVar(12) === '+12%' && U.fmtVar(-0.2) === '0%');
  ok('un importo col meno vero si rilegge', leggiImporto('−1.234,50 €') === -1234.5);
  const dir = new URL('../js/components/', import.meta.url);
  const src = readdirSync(dir).map(f => [f, readFileSync(new URL(f, dir), 'utf8')]);
  ok('variazioni sempre da fmtVar', !src.some(([, s]) => /\? '\+' : ''\}\$\{[\w.]+\}%/.test(s)));
  // etichette brevi: nessun testo fisso oltre gli 80 caratteri (le conferme sono dialoghi, a parte)
  const lunghi = src.flatMap(([f, s]) => [...s.matchAll(/<(?:p|div)[^<>`]*class="(?:meta|fr-sub|eprice-note)[^<>`]*>([^<>`$]{81,})</g)].map(m => `${f}: ${m[1].slice(0, 40)}`));
  ok('niente spiegazioni lunghe a video', !lunghi.length, lunghi.join(' | '));
  const { fmtKpi } = await import('../js/components/andamento.js');
  ok('KPI: arrotondamento e meno', fmtKpi(1.45, 'anni') === '1,5' && fmtKpi(-1.04, '%', true) === '−1,0%' && fmtKpi(-0.2, '%') === '0%');
  ok('tetto dei desideri: una scheda sola', src.filter(([, s]) => s.includes('impostaTettoDesideri')).length === 0);
}

console.log('\nCaratteri del telefono (3.87)');
{
  const leggi = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const css = leggi('css/styles.css');
  ok('nessun carattere scaricato da internet', !/@import|@font-face|https?:\/\//.test(css.replace(/http:\/\/www\.w3\.org\S*/g, '')) && !/fonts\.g/.test(leggi('index.html')));
  ok('il primo carattere e\' quello del telefono', /--font:-apple-system/.test(css));
}

console.log('\nSchede e numeri (3.88)');
{
  const leggi = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  ok('schede: una barra sola per Spese, Movimenti e Analisi, niente selettore nell\'header', ['spese', 'movimenti', 'analisi'].every(f => leggi(`js/components/${f}.js`).includes('barraSchedeHTML('))
    && !/head-seg/.test(leggi('js/app.js') + leggi('js/core/router.js')));
  ok('Deduzione: niente didascalie', !/TFR conferito|chiesti come|Mai chiesto|va chiesto/.test(leggi('js/components/deduzione.js')));
}

console.log('\nFondo pensione e mappa dei consumi (3.89)');
{
  const { coloreConsumo } = await import('../js/components/energia.js');
  const lum = (c) => { const [r, g, b] = c.map(x => { const v = x / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const [v, g, r] = [0, .5, 1].map(coloreConsumo);
  ok('consumi: verde basso, giallo medio, rosso alto', v[1] > v[0] && g[0] > 200 && g[1] > 180 && r[0] > 2 * r[1]);
  const testo = lum([10, 13, 20]);
  ok('consumi: numeri leggibili su tutta la scala', Array.from({ length: 21 }, (_, i) => (lum(coloreConsumo(i / 20)) + .05) / (testo + .05)).every(c => c >= 4.5));
  const src = readFileSync(new URL('../js/components/stipendi.js', import.meta.url), 'utf8');
  ok('fondo: il dettaglio sta nella stessa riga, mai sopra la linea', (src.match(/class="riga-doppia"/g) || []).length === 2);
}

console.log('\nStipendio intero, senza togliere gli addebiti (3.90)');
{
  const S = await import('../js/services/stipendiService.js');
  const b = { anno: 2030, mese: 5, datore: 'Alfa Spa', netto: 1800, trattenute: 1200, lordo: 3000, addebiti_netti: 200,
    contributi_inps: 300, irpef_netta: 600, cometa_dipendente: 100 };
  ok('stipendio + trattenute = lordo', S.nettoGuadagnato(b) === 2000 && S.trattenuteVere(b) === 1000 && S.nettoGuadagnato(b) + S.trattenuteVere(b) === b.lordo);
  for (const altre of [undefined, 200, 30]) {
    const t = S.dettaglioTrattenute({ ...b, altre_trattenute: altre });
    ok(`addebiti fuori dalle trattenute (vecchio campo: ${altre ?? 'assente'})`, t.totale === 1000 && t.residuo === 0 && !t.voci.some(v => v.nome === 'Altre'));
  }
  const c = readFileSync(new URL('../js/components/stipendi.js', import.meta.url), 'utf8');
  ok('nessuna pagina usa il netto o le trattenute grezze del cedolino', !/\b[bu]\.(netto|trattenute)\b/.test(c));
}

console.log('\nLinee di riferimento nei grafici (3.92)');
{
  const U = await import('../js/core/utils.js');
  const v = (a, b) => U.tacche(a, b).valori.join();
  ok('linee a valori tondi', v(0, 37000) === '0,10000,20000,30000' && v(0, 900) === '0,200,400,600,800' && v(0.11, 0.42) === '0.2,0.3,0.4', [v(0, 37000), v(0, 900), v(0.11, 0.42)].join(' | '));
  let male = '';
  for (const [a, b] of [[0, 1], [0, 7], [-12, 30], [1000, 1010], [412000, 413000], [335000, 412000], [0.12, 0.14], [900000, 1400000], [0, 13000]]) {
    const t = U.tacche(a, b), nomi = t.valori.map(x => U.fmtTacca(x, t.passo));
    if (nomi.length < 2 || nomi.length > 8 || new Set(nomi).size !== nomi.length) male += ` ${a}-${b}: ${nomi}`;
  }
  ok('da 2 a 8 linee, mai due con lo stesso numero', !male, male);
  const { costruisciSparkline } = await import('../js/core/sparkline.js');
  const { svg } = costruisciSparkline([335000, 380000, 412000].map((x, i) => ({ label: String(i), valore: x })), { scala: true });
  ok('curva: linee tonde che la contengono', svg.includes('>320k<') && svg.includes('>420k<') && (svg.match(/spark-riga/g) || []).length === 6);
  const comp = ['energia', 'analisi', 'spese', 'shared'].map(f => readFileSync(new URL(`../js/components/${f}.js`, import.meta.url), 'utf8'));
  ok('barre, KPI e ritmo usano la stessa regola', comp.every(s => /scalaTonda\(/.test(s)));
}

console.log('\nLa linea che chiude in alto (3.93)');
{
  const { scalaTonda, fmtTacca } = await import('../js/core/utils.js');
  let male = '';
  for (const [a, b, n] of [[0, 59600], [0, 18700], [0, 60000], [0, 1], [0, 7], [-1, 48], [335000, 412000], [0.07, 0.34], [2, 2], [0, 4100, 6], [0, 33800, 6]]) {
    const s = scalaTonda(a, b, n), nomi = s.valori.map(v => fmtTacca(v, s.passo));
    if (s.max < b || s.min > a || (a !== b && s.max - b > s.passo) || nomi.length < 3 || nomi.length > 12 || new Set(nomi).size !== nomi.length) male += ` ${a}-${b}: ${nomi}`;
  }
  ok('la prima linea sta sotto ai dati, l\'ultima sopra', !male, male);
}

console.log('\nGrafici: un solo riquadro di dettaglio (3.94)');
{
  const G = await import('../js/core/sparkline.js');
  const leggi = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const h = G.dettaglioGraficoHTML("'26", '10 €', [{ nome: 'A<b', valore: '4 €', colore: 'red' }]);
  ok('dettaglio: titolo, valore e voci, testo protetto', h.includes("· <b class=\"num\">10 €</b>") && h.includes('A&lt;b') && h.includes('background:red'));
  ok('dettaglio senza valore ne\' voci', !/·|ed-rows/.test(G.dettaglioGraficoHTML('x')));
  const comp = ['spese', 'energia', 'patrimonio', 'dettaglioInvestimento', 'analisi', 'stipendi', 'andamento'].map(c => leggi(`js/components/${c}.js`)).join('\n');
  ok('nessuna finestrella sopra ai dati, riquadro scritto da un punto solo', !/spark-tip|ritmo-tip|ed-title/.test(comp + leggi('css/styles.css').replace(/\.ed-title/g, '')));
  ok('colori delle curve solo nello stile', !/coloreLinea/.test(comp + leggi('js/core/sparkline.js')));
  ok('Stipendi non somma il rimborso del 730', !/cassa reale|cassaReale/i.test(leggi('js/components/stipendi.js')));
}

console.log('\nGestione categorie (3.95)');
{
  const C = await import('../js/services/categorieService.js');
  const pan = [{ id: 'a', voci: [{ macro: 'X', cat: 'Uno' }, { macro: 'X', cat: 'Due' }] }, { id: 'b', voci: [{ macro: 'Y' }] }];
  const r = C.panieriAggiornati(pan, 'X', 'Uno', '', { cat: 'Due' });
  ok('rinomina: il paniere segue, senza doppioni, gli altri non si toccano', r.length === 1 && r[0].id === 'a' && r[0].voci.length === 1 && r[0].voci[0].cat === 'Due' && pan[0].voci.length === 2);
  const righe = [{ macro: 'X', cat: 'Uno', sub: 's' }, { macro: 'Y', cat: 'A', sub: '' }, { macro: 'Y', cat: 'B', sub: '' }];
  ok('eliminare l\'ultima voce tiene chi la contiene', JSON.stringify(C.righeDaTenere(righe, 'sub', 'X', 'Uno', 's')) === '[{"macro":"X","cat":"Uno","sub":""}]'
    && JSON.stringify(C.righeDaTenere(righe, 'cat', 'X', 'Uno', '')) === '[{"macro":"X","cat":"","sub":""}]');
  ok('...solo se serve', !C.righeDaTenere(righe, 'cat', 'Y', 'A', '').length && !C.righeDaTenere(righe, 'macro', 'X', '', '').length);
  const comp = readdirSync(new URL('../js/components/', import.meta.url)).filter(f => f.endsWith('.js') && f !== 'shared.js');
  ok('una sola griglia di categorie', !comp.some(f => readFileSync(new URL('../js/components/' + f, import.meta.url), 'utf8').includes('cat-grid')));
}

console.log('\nAspetto e temi (3.96)');
{
  const A = await import('../js/services/aspettoService.js'), X = await import('../js/services/excelService.js'), I = await import('../js/core/icons.js');
  ok('aspetto: valori sconosciuti o mancanti = quelli di base', A.scriviAspetto(A.leggiAspetto('tema=fucsia;righe=compatte')) === 'tema=notte;icone=uno;righe=compatte;vetro=50' && A.leggiAspetto('vetro=37').vetro === '50' && A.leggiAspetto(undefined).tema === 'notte');
  const n = { '__aspetto': 'tema=rame;icone=gruppi;righe=comode;vetro=70', 'Casa›Tasse': 'B', '__tettoDesideri': 30 };
  ok('aspetto: va e torna dall\'Excel', JSON.stringify(X.naturaDaRighe(X.righeNatura(n)).map(r => r.valore)) === JSON.stringify(Object.values(n)));
  const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const blocco = (t) => Object.fromEntries([...css.match(new RegExp(`\\[data-tema="${t}"\\]\\{([^}]*)\\}`))[1].matchAll(/--([\w-]+):([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  const base = blocco('notte');
  const lum = (h) => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const con = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  for (const [t] of A.TEMI) {
    const c = { ...base, ...blocco(t) }, bassi = [];
    for (const s of ['bg', 'surface', 'surface-2']) for (const f of ['txt', 'txt-2', 'txt-3', 'accent', 'accent-2', 'up', 'down', 'warn', 'violet-2']) if (con(c[f], c[s]) < 4.5) bassi.push(`${f}/${s} ${con(c[f], c[s]).toFixed(2)}`);
    if (con('#FFFFFF', c['accent-solid']) < 4.5) bassi.push('bianco sul pieno');
    ok(`tema ${t}: ogni testo si legge (≥ 4,5:1)`, !bassi.length, bassi.join(', '));
    ok(`tema ${t}: solo colori previsti dal tema di base`, Object.keys(blocco(t)).every(k => k in base));
  }
  // un colore scritto a mano fuori dai temi resterebbe uguale in tutti: vietato, salvo il bianco sul pieno
  const fuori = css.replace(/(:root,)?\[data-tema="\w+"\]\{[^}]*\}/g, '');
  const fissi = [...fuori.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba\([^)]*\)/g)].map(m => m[0]).filter(x => !['#fff', '#0A0D14', 'rgba(4,4,8,.6)', 'rgba(255,255,255,.045)', 'rgba(0,0,0,.3)', 'rgba(0,0,0,.4)'].includes(x));
  ok('nessun colore scritto a mano fuori dai temi', !fissi.length, fissi.join(' '));
  ok('icone: ogni gruppo ha la sua tinta, anche uno nuovo', new Set(Object.keys(I.ICONA_MACRO).map(I.tintaMacro)).size === Object.keys(I.ICONA_MACRO).length && I.tintaMacro('Barca') === I.tintaMacro('Barca') && Number.isInteger(I.tintaMacro('Barca')));
}

console.log('\nDito sulle righe (4.8)');
{
  const { versoDito } = await import('../js/core/gesti.js');
  ok('fermo, di lato, in verticale', [versoDito(5, 5), versoDito(-30, 4), versoDito(3, 25), versoDito(-20, 18)].join() === ',x,y,y');
}

console.log('\nModifica in blocco (4.7)');
{
  const M = await import('../js/services/movimentiService.js');
  const { state } = await import('../js/core/store.js');
  const sp = { id: 'a', tipo: 'spesa', conto: 'Uno', macro: 'Casa', cat: 'Luce', sub: 'X', imp: 10, tag: ['mare'] };
  const tr = { id: 'b', tipo: 'trasferimento', conto: 'Uno', contoDest: 'Due', imp: 5, tag: [] };
  const inv = { ...tr, id: 'c', strumentoId: 's', macro: 'Investimenti' };
  // regressione: spesa -> trasferimento senza conto di arrivo, i soldi sparivano dal patrimonio
  ok('trasferimento solo con un altro conto', !M.patchAmmessa(sp, { tipo: 'trasferimento' }) && !M.patchAmmessa(sp, { tipo: 'trasferimento', altroConto: 'Uno' }) && M.patchAmmessa(sp, { tipo: 'trasferimento', altroConto: 'Due' }));
  const v = (m, p) => { const n = M.applicaPatch(m, p); return [n.tipo, n.conto, n.contoDest || ''].join(); };
  ok('una spesa va verso l\'altro conto, un\'entrata arriva da li\'', v(sp, { tipo: 'trasferimento', altroConto: 'Due' }) === 'trasferimento,Uno,Due' && v({ ...sp, tipo: 'entrata' }, { tipo: 'trasferimento', altroConto: 'Due' }) === 'trasferimento,Due,Uno');
  ok('da trasferimento: resta il conto giusto, uno solo', v(tr, { tipo: 'spesa' }) === 'spesa,Uno,' && v(tr, { tipo: 'entrata' }) === 'entrata,Due,');
  ok('investimenti: categoria e tipo non si toccano', !M.patchAmmessa(inv, { macro: 'Casa' }) && !M.patchAmmessa(inv, { tipo: 'spesa' }) && M.patchAmmessa(inv, { desc: 'x' }));
  ok('mai da un conto a se stesso', !M.patchAmmessa(tr, { conto: 'Due' }) && M.patchAmmessa(tr, { conto: 'Tre' }));
  const c = M.applicaPatch(sp, { macro: 'Casa', cat: 'Affitto', sub: '' });
  ok('la vecchia sottocategoria non resta attaccata', c.cat === 'Affitto' && c.sub === '');
  ok('una tantum in blocco, non sui trasferimenti', M.applicaPatch(sp, { unaTantum: true }).tag.join() === 'mare,una tantum' && !M.patchAmmessa(tr, { unaTantum: true }));
  const prima = state.movimenti;
  state.movimenti = [sp, { ...sp, id: 'z', cat: 'Gas', tag: [] }, tr];
  const r = M.riepilogoSelezione(['a', 'z']);
  ok('riepilogo: valori comuni e diversi', r.conto.valore === 'Uno' && r.categoria.valore === null && r.categoria.diversi === 2 && r.tag.mare === 1 && r.totali.spese === 20);
  state.movimenti = prima;
}

console.log('\nFiltri di Cerca (4.4)');
{
  const F = await import('../js/services/filtriService.js'), M = await import('../js/services/movimentiService.js');
  const { state } = await import('../js/core/store.js');
  const v = (f, id) => F.vociFiltro({ ...F.FILTRI_VUOTI, ...f }, '2026-03-31').find(x => x.id === id).valore;
  ok('importi scritti in ogni modo', ['1.200,50', '1200.5', '1.200', '12,5', '', 'x'].map(F.importoDa).join() === '1200.5,1200.5,1200,12.5,,');
  ok('periodi pronti anche a fine mese', F.periodiRapidi('2026-03-31').map(p => p.da + p.a).join() === '2026-03-012026-03-31,2026-02-012026-02-28,2026-01-012026-03-31,2025-04-012026-03-31');
  ok('etichette del periodo', [v({ da: '2025-01-01', a: '2025-12-31' }, 'periodo'), v({ da: '2026-02-01', a: '2026-02-28' }, 'periodo'), v({ da: '2025-05-03' }, 'periodo'), v({}, 'periodo')].join('|') === '2025|Mese scorso|dal 3 mag 25|');
  const g = F.filtriPerRicerca({ ...F.FILTRI_VUOTI, da: '2026-05-01', a: '2026-01-01', min: '50', max: '10' });
  ok('estremi invertiti: si rimettono in ordine', g.da === '2026-01-01' && g.min === 10 && g.max === 50);
  // regressione: un trasferimento si trovava solo dal conto di partenza
  const prima = state.movimenti;
  state.movimenti = [{ id: 'a', data: '2026-01-02', tipo: 'trasferimento', conto: 'Uno', contoDest: 'Due', imp: 5, tag: ['mare'] }, { id: 'b', data: '2026-01-03', tipo: 'spesa', conto: 'Uno', imp: 7 }];
  const ids = (f) => M.cercaMovimenti('', { ...F.filtriPerRicerca({ ...F.FILTRI_VUOTI, ...f }) }).risultati.map(m => m.id).join();
  ok('filtro conto: anche i soldi arrivati', ids({ conto: 'Due' }) === 'a' && ids({ conto: 'Uno' }) === 'b,a');
  ok('filtro tag', ids({ tag: 'mare' }) === 'a');
  state.movimenti = prima;
}

console.log('\nGrafico degli anni: obiettivo in vista (4.3)');
{
  const { colonneAnniHTML } = await import('../js/components/shared.js');
  const h = colonneAnniHTML([2024, 2025, 2026].map((anno, i) => ({ anno, valore: 30 + i })), { testo: v => `${v}%`, obiettivo: 20, nomeObiettivo: 'tetto', etichetta: 'Prova' });
  ok('il tratteggio sta sopra alle barre e sotto ai valori', h.lastIndexOf('kpi-col') < h.indexOf('kpi-obj') && h.indexOf('kpi-obj') < h.indexOf('kpi-lab'));
}

console.log('\nIcone di categorie e sottocategorie (3.97)');
{
  const C = await import('../js/core/iconeCategorie.js'), S = await import('../js/services/iconeService.js'), X = await import('../js/core/icons.js');
  const { state } = await import('../js/core/store.js');
  const chiavi = C.CATALOGO_ICONE.map(v => v[0]), disegni = C.CATALOGO_ICONE.map(v => v[3]);
  ok('catalogo: chiavi e disegni tutti diversi, anche da quelli dei gruppi', new Set(chiavi).size === chiavi.length
    && new Set([...disegni, ...Object.values(X.ICONA_MACRO).map(s => s.replace(/^<svg[^>]*>|<\/svg>$/g, ''))]).size === disegni.length + Object.keys(X.ICONA_MACRO).length);
  const attese = { Carburante: 'carburante', Benzina: 'benzina', Colazione: 'colazione', 'Trasporti Pubblici': 'mezzi', Riparazioni: 'riparazioni', Sport: 'sport', Azioni: 'azioni',
    'Cibo per Animali': 'ciotola', Cibo: 'cibo', 'Rimborso IRPEF': 'percento', Rimborsi: 'rimborso', 'Abbonamenti TV': 'tv', Abbonamenti: 'abbonamenti', 'Manutenzione Auto': 'manutAuto', 'Manutenzione Casa': 'manutenzione', Gas: 'gas', Acqua: 'acqua' };
  const sbagliate = Object.entries(attese).filter(([n, k]) => C.proponiIcona(n) !== k).map(([n]) => `${n}=${C.proponiIcona(n)}`);
  ok('il nome propone l\'icona giusta (parole intere: Colazione non e\' "azione")', !sbagliate.length, sbagliate.join(' '));
  ok('nome sconosciuto: nessuna proposta', C.proponiIcona('Xyz') === null && C.proponiIcona('') === null);
  const prima = state.categorie;
  state.categorie = [{ macro: 'Casa', cat: 'Utenze', sub: '', icona: 'stella' }, { macro: 'Casa', cat: 'Utenze', sub: 'Gas', icona: 'nonesiste' }];
  ok('scelta a mano > nome > categoria > generica', S.chiaveIcona('Casa', 'Utenze') === 'stella' && S.chiaveIcona('Casa', 'Utenze', 'Gas') === 'gas'
    && S.chiaveIcona('Casa', 'Utenze', 'Xyz') === 'stella' && S.chiaveIcona('Casa', 'Xyz') === 'altro' && S.chiaveIcona('Casa') === null);
  ok('gruppo: resta il suo disegno; la tinta e\' sempre del gruppo', S.iconaCategoria('Casa') === X.iconaMacro('Casa') && S.iconaCategoria('Casa', 'Utenze', 'Gas').includes(`--tinta:${X.tintaMacro('Casa')}`));
  state.categorie = prima;
  const comp = readdirSync(new URL('../js/components/', import.meta.url)).map(f => readFileSync(new URL('../js/components/' + f, import.meta.url), 'utf8')).join('\n');
  ok('le pagine chiedono l\'icona solo a iconaCategoria', !/iconaMacro\((?!'Casa'\))/.test(comp));
  const ex = readFileSync(new URL('../js/services/excelService.js', import.meta.url), 'utf8');
  ok('l\'icona scelta va e torna dall\'Excel', /Icona: c\.icona/.test(ex) && /icona: r\.Icona/.test(ex));
}

console.log('\nVersione 4.0: backup, date future, grafici uguali');
{
  const X = await import('../js/services/excelService.js'), B = await import('../js/services/backupService.js'), M = await import('../js/services/movimentiService.js');
  const P = await import('../js/services/patrimonioService.js'), CF = await import('../js/services/confrontoService.js'), E = await import('../js/services/energiaService.js');
  const U = await import('../js/core/utils.js'), PN = await import('../js/services/panieriService.js');
  const leggi = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const { state } = await import('../js/core/store.js');
  const prima = { ...state };

  // Excel: esportato e riletto, ogni store del backup torna identico (come in un foglio vero:
  // tutte le righe hanno tutte le colonne, quelle senza valore sono '')
  const dati = backupProva();
  dati.regole = [{ id: 'reg1', nome: 'Prova' }]; dati.snapshot = [{ id: '2026-01', annomese: '2026-01', data: '2026-01-31', netto: 10.5, fondoIncluso: true }];
  dati.tag = [{ id: 't1', nome: 'prova', colore: '' }]; dati.eventiMutuo = [{ id: 'e1', tipo: 'estinzione_parziale', importo: 100, data: '2026-01-10', riferimento: 'mutuo-principale' }];
  dati.movimenti[0].strumentoId = 'str1';
  // i valori sottintesi, che il foglio scrive per esteso
  for (const r of [...dati.mutuo, ...dati.finanziamenti]) r.generaRicorrenza = true;
  for (const r of dati.finanziamenti) { r.giorno_addebito ??= 1; r.attivo ??= true; }
  for (const r of dati.bollette) r.origine ??= 'backup';
  const fogli = new Map(X.fogliBackup(dati).map(([nome, righe]) => {
    const colonne = [...new Set(righe.flatMap(r => Object.keys(r)))];
    return [nome, righe.map(r => Object.fromEntries(colonne.map(c => [c, r[c] ?? ''])))];
  }));
  ok('Excel: nessuna cella con oggetti o oltre il limite', [...fogli.values()].flat().every(r => Object.values(r).every(v => typeof v !== 'object' && String(v).length < 32767)));
  const { nuovi, preservati } = X.datiDaFogli((n) => fogli.get(n) || []);
  // campi vuoti (null, '', assenti) valgono uguale: l'app li legge allo stesso modo
  const pulito = (v) => (Array.isArray(v) ? v.map(pulito) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== '' && x !== undefined && x !== false).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, pulito(x)])) : v);
  const chiaveDi = (r) => String(r.id ?? r.chiave ?? r.anno);
  const ordinati = (righe) => JSON.stringify(righe.map(pulito).sort((a, b) => chiaveDi(a).localeCompare(chiaveDi(b))));
  for (const s of B.STORE_DATI) {
    const a = ordinati(dati[s]), b = ordinati(nuovi[s] || []);
    let i = 0; while (a[i] === b[i] && i < a.length) i++;
    ok(`Excel: '${s}' va e torna identico`, a === b, `${a.slice(Math.max(0, i - 60), i + 60)}  <>  ${b.slice(Math.max(0, i - 60), i + 60)}`);
  }
  ok('Excel: nessuno store dimenticato', !preservati.length, preservati.join());
  const strano = { id: 'x', n: null, v: '', t: 'null', q: '"virgolette', p: '[1]', o: { a: [1, { b: 'c' }] }, z: 0, f: false, lungo: 'a'.repeat(70000) };
  ok('colonne grezze: nulli, testi che sembrano JSON e testi lunghissimi', JSON.stringify(X.daColonneGrezze(X.colonneGrezze(strano))) === JSON.stringify(strano));
  const vecchio = X.datiDaFogli((n) => (n === 'Conti' ? [{ Nome: 'Uno', Tipo: 'liquidita', SaldoIniziale: 5, DataSaldo: '2026-01-01', Attivo: true }] : []));
  ok('file di prima della 4.0: si tocca solo quello che contiene', Object.keys(vecchio.nuovi).join() === 'conti' && vecchio.nuovi.conti[0].id && vecchio.preservati.includes('stipendi'));

  // il promemoria lo spegne solo il backup completo; i ripristini in una transazione sola
  const imp = leggi('js/components/impostazioni.js'), bk = leggi('js/services/backupService.js'), xl = leggi('js/services/excelService.js');
  ok('Esporta Excel non spegne il promemoria', imp.split('registraBackupFatto()').length === 2 && /esportaJSON\(\);\s*await registraBackupFatto\(\)/.test(imp));
  ok('ripristino: mai svuotare uno store alla volta', !/dbClear|dbBulkPut/.test(bk + xl) && bk.split('dbSostituisci(').length === 3);

  // patrimonio: con una rilevazione di questo mese l'ultimo punto resta il netto di oggi
  const am = U.oggiAnnomese(), oggi = U.todayISO(), c = { id: 'c1', nome: 'Prova', tipo: 'liquidita', saldo_iniziale: 0 };
  Object.assign(state, { conti: [c], _idxContoByNome: { Prova: c }, stipendi: [], mutuo: null, finanziamenti: [], snapshot: [{ id: am, annomese: am, netto: 5 }],
    movimenti: [{ id: 'm1', data: `${am}-01`, annomese: am, tipo: 'entrata', imp: 100, conto: 'Prova', tag: [] }] });
  const ultimo = P.serieStoricoPatrimonio().punti.at(-1);
  ok('patrimonio: la linea finisce sul totale scritto in alto', ultimo.valore === P.patrimonioNetto() && ultimo.valore === 100 && !ultimo.stima, JSON.stringify(ultimo));

  // una spesa gia' datata piu' avanti non entra nelle analisi "fino a oggi"
  const sp = (data, imp) => ({ id: data, data, annomese: data.slice(0, 7), tipo: 'spesa', macro: 'Casa', cat: 'Utenze', sub: '', imp, tag: [] });
  state.movimenti = [sp('2025-01-02', 10), sp('2026-01-02', 40), sp('2027-01-12', 190)];
  ok('anno nuovo con sole spese future: non compare ancora', M.spesePerAnno('2027-01-03').map(d => d.anno).join() === '2025,2026');
  ok('...e niente −100%', M.confrontoAnnoPrima(m => m.tipo === 'spesa', '2027', '2027-01-03').pct === null);
  ok('...ne\' nei panieri', PN.sommaPaniere([{ macro: 'Casa' }], '2027', '2027-01-03').tot === 0 && PN.analisiPaniere([{ macro: 'Casa' }], '2027-01-03').anni.length === 2);
  ok('dal giorno giusto conta', M.spesePerAnno('2027-01-12').at(-1).totale === 190);
  ok('voce senza nome: dice cosa manca', M.aggregaPerLivello(state.movimenti, 'sub')[0].chiave === 'Senza sottocategoria');

  ok('Confronta: a gennaio parte dai due anni completi, da febbraio dall\'anno in corso', CF.anniPredefiniti(['2024', '2025', '2026', '2027'], '2027-01-20').join() === '2025,2026'
    && CF.anniPredefiniti(['2024', '2025', '2026', '2027'], '2027-02-01').join() === '2026,2027' && CF.anniPredefiniti(['2026', '2027'], '2027-01-20').join() === '2026,2027');

  // energia: il mese ha lo stesso numero nelle barre e nella mappa, e le fasce lo sommano
  ok('parti intere che sommano al totale', U.partiIntere([85.6, 94.6, 66.8], 247).join() === '86,94,67' && U.partiIntere([0, 0], 5).join() === '0,0');
  Object.assign(state, { bollette: dati.bollette, consumiMensili: dati.consumiMensili });
  const { celle } = E.heatmapConsumi(), storti = [];
  for (const anno of E.anniDisponibili()) for (const m of E.serieFasceMensile(anno)) {
    if (celle[`${anno}-${m.mese}`] !== m.tot || m.f1 + m.f2 + m.f3 !== m.tot) storti.push(`${anno}-${m.mese}: ${celle[`${anno}-${m.mese}`]} ${m.tot}`);
  }
  ok('energia: barre del mese e mappa dicono lo stesso numero', !storti.length, storti.join(' | '));
  Object.assign(state, prima);

  const comp = readdirSync(new URL('../js/components/', import.meta.url)).map(f => leggi('js/components/' + f)).join('\n');
  ok('colonne per anno: un disegno solo', comp.split('class="kpi-chart"').length === 2 && !/height:120px/.test(comp));
}

console.log(`\n${passati} passati, ${falliti} falliti\n`);
process.exit(falliti ? 1 : 0);

// router.js — Routing basato su hash con supporto a parametri.
// Formato rotta: #/nome?chiave=valore&... — i parametri servono per il drill-down
// (es. #/spese?macro=Casa&cat=Bollette) e per i filtri dei movimenti.

import { creaNavigazione, ROTTE_PRINCIPALI, ETICHETTA_TAB, eRadice } from './navigazione.js';

const routes = {};
let _current = null;

// ---- NAVIGAZIONE INDIETRO (3.59): pile per scheda in navigazione.js ----
const _nav = creaNavigazione();
let _tabRichiesta = null;     // scheda toccata nella barra in basso
let _sostituisci = false;     // il prossimo cambio di hash è un location.replace
// Specchio della cronologia del browser: [{ n, h }]. Ogni voce della cronologia
// riceve un numero (history.state.navN) la prima volta che si apre: così un
// ritorno con il "back" del browser si riconosce con certezza, anche quando
// porta a un hash uguale a uno già visto (es. tornando su una scheda).
const _storia = [];
let _seq = Date.now();

const _vaiA = (hash) => { if (location.hash === hash) renderCurrent(); else location.hash = hash; };

// "Indietro": se la pagina precedente della cronologia è proprio la destinazione
// si usa history.back() (come il browser); altrimenti si SOSTITUISCE la pagina
// corrente con la destinazione (app riaperta su una sottopagina, cambio scheda):
// non si resta mai bloccati e la cronologia non cresce.
export const indietro = () => {
  const d = _nav.destinazioneIndietro();
  if (!d) return;
  if (_storia.length >= 2 && _storia[_storia.length - 2].h === d.hash) { history.back(); return; }
  if (location.hash === d.hash) { renderCurrent(); return; }
  _sostituisci = true;
  location.replace(d.hash);
};

// Tocco su una scheda: quella attiva torna alla radice (se è già lì, torna in
// cima alla pagina); un'altra si ritrova dove la si era lasciata.
export const vaiTab = (tab) => {
  if (tab === _nav.tab && _current && eRadice(_current.name, _current.params)) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  _tabRichiesta = tab;
  _vaiA(_nav.destinazioneTab(tab).hash);
};

export const tabAttiva = () => _nav.tab;

export const registerRoute = (name, handler) => { routes[name] = handler; };

// Costruisce un hash con parametri
export const buildHash = (name, params = {}) => {
  const q = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return `#/${name}${q ? '?' + q : ''}`;
};

export const navigate = (name, params = {}) => {
  const h = buildHash(name, params);
  if (location.hash === h) renderCurrent(); else location.hash = h;
};

export const parseHash = () => {
  const raw = location.hash.replace(/^#\//, '') || 'spese';
  const [name, query] = raw.split('?');
  const params = {};
  if (query) for (const pair of query.split('&')) {
    const [k, v] = pair.split('=');
    params[decodeURIComponent(k)] = decodeURIComponent(v || '');
  }
  return { name, params };
};

export const currentRoute = () => _current;

export const renderCurrent = async () => {
  const { name, params } = parseHash();
  _current = { name, params };
  const handler = routes[name] || routes['spese'];

  // specchio della cronologia (vedi _storia)
  const h = location.hash || '#/spese';
  const n = history.state && history.state.navN;
  if (_sostituisci || n == null) {                 // voce nuova (o sostituita)
    const nuovo = ++_seq;
    try { history.replaceState({ ...(history.state || {}), navN: nuovo }, ''); } catch { /* ignora */ }
    if (_sostituisci) _storia.pop();
    _sostituisci = false;
    _storia.push({ n: nuovo, h });
  } else {                                         // voce già vista: back/forward del browser
    const i = _storia.findIndex(x => x.n === n);
    if (i >= 0) _storia.length = i + 1; else _storia.push({ n, h });
  }
  if (_storia.length > 200) _storia.splice(0, _storia.length - 200);
  _nav.registra(routes[name] ? name : 'spese', routes[name] ? params : {}, _tabRichiesta);
  _tabRichiesta = null;

  const root = document.getElementById('app-root');
  root.className = 'app-main view-' + name;
  root.innerHTML = '';
  // lo swipe "su di livello" di una pagina (abilitaSwipeIndietro) vale solo per
  // quella pagina: root sopravvive ai cambi di rotta, la callback no
  root._swipeBackCb = null;
  delete root.dataset.swipeIndietro;
  // il chrome (header) si aggiorna PRIMA del render: così il componente può
  // sovrascriverlo quando serve (es. breadcrumb del drill in Analisi).
  _updateChrome(name, params);
  await handler(root, params);

  // il titolo vero della pagina diventa l'etichetta "‹ Titolo" di chi viene dopo
  const vt = document.getElementById('view-title');
  if (vt && vt.style.display !== 'none') _nav.impostaTitolo(vt.textContent.trim());
  document.body.dataset.rotta = h;   // pagina disegnata (i collaudi aspettano questo)

  window.scrollTo(0, 0);
};

// Aggiorna barra di navigazione attiva e visibilità del tasto indietro
const _updateChrome = (name, params = {}) => {
  // la scheda evidenziata è quella in cui si è, anche nelle sottopagine
  document.querySelectorAll('.bottom-nav a').forEach(a =>
    a.classList.toggle('active', a.dataset.route === _nav.tab));
  // pagine di inserimento/modifica: 'nuovo' (nuova operazione), 'modifica' (spesa
  // o ricorrenza). Header uniforme: niente + né freccia, solo "Annulla" a sinistra
  // e il titolo CENTRATO. Per il nuovo inserimento il titolo è nascosto del tutto.
  const isInserimento = name === 'nuovo' || name === 'modifica';
  const isRicerca = name === 'ricerca';
  // indietro: in ogni sottopagina, comprese le principali aperte con un filtro
  // (es. Movimenti di una categoria); Analisi risale col suo percorso
  const conIndietro = !eRadice(name, params) && !isInserimento && !isRicerca && name !== 'analisi';
  const back = document.getElementById('btn-back');
  if (back) {
    back.style.display = conIndietro ? 'flex' : 'none';
    const d = conIndietro ? _nav.destinazioneIndietro() : null;
    const lbl = back.querySelector('.back-lbl');
    if (lbl) lbl.textContent = d ? d.titolo : '';
    back.setAttribute('aria-label', d ? `Indietro a ${d.titolo}` : 'Indietro');
  }
  // HEADER COMPATTO: nelle pagine principali il titolo è ridondante (c'è il tab
  // evidenziato sotto) e sparisce; resta nelle sottopagine come breadcrumb.
  // La lente vive solo nei Movimenti. Il selettore periodo (head-seg) vive
  // nell'header in Spese e Movimenti; il + si sposta a destra nelle sottopagine.
  const titolo = document.getElementById('view-title');
  if (titolo) {
    // Patrimonio mostra il titolo nell'header (col filtro a sinistra); le altre
    // principali no. Le sottopagine sì.
    const mostraTitolo = !(ROTTE_PRINCIPALI.includes(name) && name !== 'patrimonio' && name !== 'analisi') && name !== 'nuovo';
    titolo.style.display = mostraTitolo ? 'block' : 'none';
    if (name === 'patrimonio') titolo.textContent = 'Patrimonio';
    if (name === 'analisi') titolo.textContent = 'Analisi';
    // titolo centrato nelle pagine con Annulla a sinistra (modifica, modifica ricorrenza)
    titolo.classList.toggle('center', isInserimento && name !== 'nuovo');
  }
  // lente: VISIBILE solo nei Movimenti; nelle altre principali resta invisibile ma
  // occupa il suo spazio (il selettore centrale rimane perfettamente centrato).
  const lente = document.getElementById('btn-search');
  if (lente) {
    if (name === 'patrimonio' || name === 'analisi' || conIndietro) {
      lente.style.display = 'none';   // in Patrimonio al suo posto c'è il filtro
    } else if (ROTTE_PRINCIPALI.includes(name)) {
      lente.style.display = 'flex';
      lente.style.visibility = name === 'movimenti' ? 'visible' : 'hidden';
      lente.style.pointerEvents = name === 'movimenti' ? 'auto' : 'none';
    } else {
      lente.style.display = 'none';
    }
  }
  // + e Annulla: gestiti con isInserimento/isRicerca
  const addBtn = document.getElementById('btn-add');
  // Energia e Stipendi hanno il loro pulsante dedicato in fondo alla pagina: il "+"
  // in alto (che crea un MOVIMENTO) lì confonde e basta.
  const senzaPiu = ['energia', 'energia-bollette', 'energia-anno', 'bolletta-dettaglio',
    'stipendi', 'stipendi-anno', 'stipendi-storico', 'stipendi-fondo', 'bilancio', 'bisogni', 'andamento', 'una-tantum',
    'fisco', 'fisco-dichiarazioni', 'deduzione',
    'stipendio-dettaglio', 'stipendio-nuovo'].includes(name);
  if (addBtn) addBtn.style.display = (isInserimento || isRicerca || senzaPiu) ? 'none' : 'flex';
  const annulla = document.getElementById('btn-annulla');
  if (annulla) annulla.style.display = (isInserimento || isRicerca) ? 'flex' : 'none';
  // filtro patrimonio: visibile SOLO nella pagina Patrimonio, a sinistra del titolo
  const filtroPat = document.getElementById('btn-filtro-pat');
  if (filtroPat) filtroPat.style.display = (name === 'patrimonio') ? 'flex' : 'none';
  const seg = document.getElementById('head-seg');
  if (seg) {
    const usaSeg = name === 'spese' || name === 'movimenti';
    seg.style.display = usaSeg ? 'flex' : 'none';
    if (!usaSeg) seg.innerHTML = '';
  }
  const spacer = document.getElementById('head-spacer');
  if (spacer) spacer.style.display = (ROTTE_PRINCIPALI.includes(name) && !['spese', 'movimenti'].includes(name)) ? 'block' : 'none';
  const headerEl = document.getElementById('app-header');
  if (headerEl) headerEl.classList.toggle('sub', !ROTTE_PRINCIPALI.includes(name));
};

// Swipe dal BORDO SINISTRO = indietro, in ogni sottopagina (l'app aperta dalla
// Home di iPhone non ha il gesto nativo). Le pagine con uno swipe "su di livello"
// tutto loro (drill, percorso in Analisi) lo gestiscono da sé.
const BORDO = 28;
const _abilitaSwipeBordo = () => {
  let x0 = null, y0 = null;
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    const back = document.getElementById('btn-back');
    const attivo = back && back.style.display !== 'none';
    x0 = y0 = null;
    if (!attivo || t.clientX > BORDO || e.target.closest?.('[data-swipe-indietro]')) return;
    x0 = t.clientX; y0 = t.clientY;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    x0 = y0 = null;
    if (dx < 70 || Math.abs(dy) > dx * 0.6) return;
    indietro();
  }, { passive: true });
};

export const initRouter = () => {
  window.addEventListener('hashchange', renderCurrent);
  _abilitaSwipeBordo();
  if (!location.hash) location.hash = '#/spese';
  else renderCurrent();
};

export { ROTTE_PRINCIPALI, ETICHETTA_TAB };

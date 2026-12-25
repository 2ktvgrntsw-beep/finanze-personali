// navigazione.js — Dove porta "indietro" (3.59). Logica PURA, testabile in Node.
//
// Come in un'app iPhone, ogni scheda della barra in basso ha la sua PILA di pagine:
// - si entra in una sottopagina → la pagina va in cima alla pila della scheda attiva;
// - "indietro" (‹, swipe dal bordo sinistro) torna alla pagina sotto nella pila;
//   se la pila è vuota (app riaperta su una sottopagina, link diretto) torna alla
//   PAGINA MADRE fissa della tabella GENITORE: mai bloccati;
// - toccare la scheda già attiva torna alla sua radice;
// - toccare un'altra scheda la ritrova dove la si era lasciata.
// Il router (router.js) chiama `registra` a ogni cambio di pagina e chiede qui la
// destinazione dell'indietro; questo modulo non tocca né DOM né history.

export const ROTTE_PRINCIPALI = ['spese', 'movimenti', 'patrimonio', 'ricorrenti', 'analisi', 'impostazioni'];
export const ETICHETTA_TAB = {
  spese: 'Spese', movimenti: 'Movimenti', patrimonio: 'Patrimonio',
  ricorrenti: 'Ricorrenti', analisi: 'Analisi', impostazioni: 'Altro',
};
// pagine "di passaggio": non si ritrovano tornando su una scheda
const TRANSITORIE = ['nuovo', 'modifica', 'ricerca'];

// Pagina madre di ogni sottopagina: nome di rotta, oppure funzione dei parametri
// che restituisce { name, params }. Le principali con parametri (es. movimenti
// filtrati) hanno come madre la radice della stessa scheda.
const GENITORE = {
  drill: (p) => (p.cat ? { name: 'drill', params: { macro: p.macro, periodo: p.periodo, mese: p.mese } } : 'spese'),
  analisi: (p) => (p.sub ? { name: 'analisi', params: { macro: p.macro, cat: p.cat } }
    : p.cat ? { name: 'analisi', params: { macro: p.macro } } : 'analisi'),
  ricerca: 'movimenti',
  nuovo: 'movimenti', modifica: 'movimenti',
  conti: 'patrimonio', mutuo: 'patrimonio', finanziamenti: 'patrimonio', investimenti: 'patrimonio',
  'dettaglio-investimento': 'investimenti',
  categorie: (p) => (p.macro ? 'categorie' : 'impostazioni'), energia: 'impostazioni', aspetto: 'impostazioni',
  stipendi: 'impostazioni', fisco: 'impostazioni',
  'energia-anno': 'energia', 'bolletta-dettaglio': 'energia', 'bolletta-nuova': 'energia', 'bollette-storico': 'energia',
  'stipendi-anno': 'stipendi', 'stipendio-dettaglio': 'stipendi', 'stipendi-storico': 'stipendi',
  'stipendi-fondo': 'stipendi', 'stipendio-nuovo': 'stipendi',
  'fisco-dichiarazioni': 'fisco', deduzione: 'fisco',
  bilancio: 'analisi', bisogni: 'analisi', andamento: 'analisi', paniere: 'analisi', 'una-tantum': 'analisi',
};

// Titoli di riserva (per l'etichetta "‹ Madre" quando la madre non è ancora stata
// aperta): di norma si usa il titolo che la pagina ha mostrato davvero.
const TITOLO = {
  ricerca: 'Cerca', conti: 'Conti', mutuo: 'Mutuo', finanziamenti: 'Finanziamenti',
  investimenti: 'Investimenti', 'dettaglio-investimento': 'Investimento', categorie: 'Categorie',
  aspetto: 'Aspetto', energia: 'Energia', stipendi: 'Stipendi', fisco: 'Fisco',
  'energia-anno': 'Riepilogo', 'bolletta-dettaglio': 'Bolletta', 'bollette-storico': 'Storico',
  'stipendi-anno': 'Stipendi', 'stipendio-dettaglio': 'Busta', 'stipendi-storico': 'Storico buste',
  'stipendi-fondo': 'Fondo pensione', deduzione: 'Deduzione', 'fisco-dichiarazioni': 'Dichiarazioni',
  bilancio: 'Bilancio', 'una-tantum': 'Una tantum', bisogni: 'Bisogni e desideri', andamento: 'Andamento', paniere: 'Paniere',
};

const _pulisci = (params = {}) => Object.fromEntries(
  Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));

// stesso formato di buildHash (router.js), duplicato qui per restare senza DOM
export const hashDi = (name, params = {}) => {
  const q = Object.entries(_pulisci(params))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return `#/${name}${q ? '?' + q : ''}`;
};

export const eRadice = (name, params = {}) =>
  ROTTE_PRINCIPALI.includes(name) && Object.keys(_pulisci(params)).length === 0;

// madre di una pagina ({ name, params }), null per le radici delle schede
export const genitoreDi = (name, params = {}) => {
  if (eRadice(name, params)) return null;
  let g = GENITORE[name];
  if (typeof g === 'function') g = g(params);
  if (!g) g = ROTTE_PRINCIPALI.includes(name) ? name : 'spese';
  return typeof g === 'string' ? { name: g, params: {} } : { name: g.name, params: _pulisci(g.params) };
};

// catena dalla radice della scheda fino alla pagina (inclusa)
export const catenaDi = (name, params = {}) => {
  const catena = [{ name, params: _pulisci(params) }];
  for (let g = genitoreDi(name, params), n = 0; g && n < 10; g = genitoreDi(g.name, g.params), n++) catena.unshift(g);
  return catena;
};

export const tabDi = (name, params = {}) => catenaDi(name, params)[0].name;

export const titoloDi = (name, params = {}) => {
  if (eRadice(name, params)) return ETICHETTA_TAB[name];
  if (name === 'categorie' && params.macro) return params.macro;
  if (name === 'analisi' || name === 'drill') return params.sub || params.cat || params.macro || ETICHETTA_TAB[tabDi(name, params)];
  if (ROTTE_PRINCIPALI.includes(name)) return params.sub || params.cat || params.macro || ETICHETTA_TAB[name];
  return TITOLO[name] || 'Indietro';
};

const _voce = (name, params) => ({ name, params: _pulisci(params), hash: hashDi(name, params), titolo: titoloDi(name, params) });

// stessa pagina con un altro mese/periodo (frecce ‹ › del drill): non è un passo
// in avanti, l'indietro non deve ripercorrere i mesi uno per uno
const TEMPO = ['mese', 'periodo', 'anno'];
const _soloTempoCambia = (a, b) => {
  if (a.name !== b.name) return false;
  const k = new Set([...Object.keys(a.params), ...Object.keys(b.params)]);
  for (const x of k) if (!TEMPO.includes(x) && a.params[x] !== b.params[x]) return false;
  return true;
};

// Stato della navigazione: una pila per scheda + la scheda attiva.
export const creaNavigazione = () => {
  const pile = {};
  let tab = null;

  // Registra la pagina appena aperta. `tabRichiesta`: la scheda toccata nella
  // barra in basso (altrimenti la si deduce). Restituisce la scheda attiva.
  const registra = (name, params = {}, tabRichiesta = null) => {
    const v = _voce(name, params);
    if (eRadice(name, params)) {                       // radice: la pila riparte da qui
      tab = name; pile[tab] = [v]; return tab;
    }
    if (tabRichiesta && pile[tabRichiesta]) tab = tabRichiesta;
    // già nella pila della scheda attiva (indietro, percorso cliccato): si taglia lì
    const cerca = (t) => (pile[t] || []).map(x => x.hash).lastIndexOf(v.hash);
    if (tab && cerca(tab) >= 0) { pile[tab].length = cerca(tab) + 1; return tab; }
    // in cima a un'altra scheda (indietro del browser che attraversa le schede)
    const altra = Object.keys(pile).find(t => t !== tab && cerca(t) >= 0);
    if (altra) { tab = altra; pile[tab].length = cerca(tab) + 1; return tab; }
    if (!tab) {                                         // primo avvio su una sottopagina
      const catena = catenaDi(name, params);
      tab = catena[0].name;
      pile[tab] = catena.map(c => _voce(c.name, c.params));
      return tab;
    }
    const cima = pile[tab][pile[tab].length - 1];
    if (cima && _soloTempoCambia(cima, v)) pile[tab][pile[tab].length - 1] = v;   // frecce del mese: stessa pagina
    else pile[tab].push(v);                             // si entra più a fondo nella scheda
    return tab;
  };

  // il titolo vero mostrato dalla pagina (per l'etichetta "‹ Titolo" di chi viene dopo)
  const impostaTitolo = (titolo) => {
    const p = pile[tab];
    if (p && p.length && titolo && !eRadice(p[p.length - 1].name, p[p.length - 1].params)) p[p.length - 1].titolo = titolo;
  };

  // dove porta "indietro": la pagina sotto nella pila, altrimenti la madre
  const destinazioneIndietro = () => {
    const p = pile[tab] || [];
    if (p.length >= 2) return p[p.length - 2];
    const cima = p[p.length - 1];
    if (!cima) return null;
    const g = genitoreDi(cima.name, cima.params);
    return g ? _voce(g.name, g.params) : null;
  };

  // dove porta il tocco su una scheda: radice se è quella attiva, altrimenti
  // l'ultima pagina lasciata lì (saltando inserimenti e ricerca)
  const destinazioneTab = (t) => {
    if (t === tab || !pile[t]) return _voce(t, {});
    const p = pile[t];
    while (p.length > 1 && TRANSITORIE.includes(p[p.length - 1].name)) p.pop();
    return p[p.length - 1];
  };

  return {
    registra, impostaTitolo, destinazioneIndietro, destinazioneTab,
    get tab() { return tab; },
    pila: (t = tab) => (pile[t] || []).slice(),
  };
};

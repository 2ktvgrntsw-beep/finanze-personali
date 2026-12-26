// passaggi.js — Passaggi continui fra le pagine (4.2): il riquadro toccato si allarga fino a
// diventare la pagina, e tornando indietro la pagina si richiude li' dentro. Solo effetto
// visivo: dove il browser non lo sa fare, o con "Riduci movimento", la pagina cambia e basta.
// I colori e i tempi stanno in styles.css (sezione PASSAGGI).

const TOCCABILI = 'button,a,label,[role="button"],.mov,.catrow,.patrow,.recrow,.menu-riga,.card';
const _punti = new Map();        // hash della pagina -> riquadro da cui e' stata aperta
let _tocco = null;               // ultimo riquadro toccato { r, t }
let _dalSistema = false;         // il telefono ha gia' animato il ritorno (gesto di Safari)

// riquadro -> i quattro margini di clip-path, dentro lo schermo. Funzione pura.
export const marginiDi = (r, w, h) => {
  const stretto = (v, max) => Math.round(Math.min(Math.max(v, 0), max));
  return [stretto(r.top, h - 1), stretto(w - r.right, w - 1), stretto(h - r.bottom, h - 1), stretto(r.left, w - 1)]
    .map(v => `${v}px`).join(' ');
};

export const seguiTocchi = () => {
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.(TOCCABILI);
    _tocco = el && !el.closest('.bottom-nav,.app-header,.sheet-bg') ? { r: el.getBoundingClientRect(), t: performance.now() } : null;
  }, true);
  window.addEventListener('popstate', (e) => { _dalSistema = !!e.hasUAVisualTransition; });
};

// verso: 'avanti' | 'indietro' | 'scheda'. `disegna` cambia la pagina (puo' essere asincrona).
export const conPassaggio = (verso, da, a, disegna) => {
  const tocco = _tocco && performance.now() - _tocco.t < 1000 ? _tocco.r : null;
  _tocco = null;
  if (verso === 'avanti') { if (tocco) _punti.set(a, tocco); else _punti.delete(a); }
  const saltare = _dalSistema || !document.startViewTransition || document.hidden
    || matchMedia('(prefers-reduced-motion: reduce)').matches;
  _dalSistema = false;
  if (saltare) return disegna();
  const punto = verso === 'avanti' ? tocco : verso === 'indietro' ? _punti.get(da) : null;
  const html = document.documentElement;
  if (punto) html.style.setProperty('--punto', marginiDi(punto, innerWidth, innerHeight));
  html.dataset.passaggio = punto ? verso : 'scheda';
  const t = document.startViewTransition(disegna);
  const mio = conPassaggio.ultimo = t;
  t.ready.catch(() => { /* saltato: un altro cambio di pagina e' gia' partito */ });
  t.finished.catch(() => {}).then(() => { if (conPassaggio.ultimo === mio) delete html.dataset.passaggio; });
  return t.updateCallbackDone;
};

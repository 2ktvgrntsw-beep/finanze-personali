// gesti.js — Il dito sulla riga di un elenco (4.8): tocco, pressione lunga, trascinamento di lato.
// Un'unica regola per Movimenti e Cerca. La pressione lunga vale solo col dito FERMO: si annulla
// se si sposta in qualsiasi direzione, se la pagina scorre, se arriva un secondo dito, e non parte
// quando si tocca per fermare lo scorrimento.

const DURATA = 600, TOLLERANZA = 10, DOPO_SCORRIMENTO = 250, DOPO_TOCCO = 800;
let _scorso = -Infinity, _toccato = -Infinity, _timer = null;
// Dopo una pressione lunga la lista e' ridisegnata sotto al dito: il clic che arriva quando lo si
// alza cadrebbe sulla riga nuova e la toglierebbe subito dalla selezione. Fino a qui si ignora.
let _muto = 0;
const _alzato = () => { if (_muto === Infinity) _muto = performance.now() + 400; };
const _ferma = () => { clearTimeout(_timer); _timer = null; };
if (typeof window !== 'undefined') {
  window.addEventListener('scroll', () => { _scorso = performance.now(); _ferma(); }, { passive: true, capture: true });
  window.addEventListener('mouseup', _alzato, true);
}

// da che parte va il dito: '' finche' e' fermo, 'x' solo se va chiaramente di lato
export const versoDito = (dx, dy) => (Math.hypot(dx, dy) <= TOLLERANZA ? '' : Math.abs(dx) > Math.abs(dy) * 1.5 ? 'x' : 'y');

// puoLungo() dice se adesso la pressione lunga serve; trascina(dx) segue il dito, rilascia(dx)
// alla fine (0 se il gesto e' stato interrotto)
export const gestiRiga = (el, { tocco, lungo, puoLungo = () => true, trascina, rilascia }) => {
  let x0 = 0, y0 = 0, dx = 0, verso = '', lungoFatto = false;
  const inizio = (x, y) => {
    _ferma(); _muto = 0;
    x0 = x; y0 = y; dx = 0; verso = ''; lungoFatto = false;
    if (!puoLungo() || performance.now() - _scorso < DOPO_SCORRIMENTO) return;
    _timer = setTimeout(() => {
      _timer = null; lungoFatto = true; _muto = Infinity;
      if (navigator.vibrate) navigator.vibrate(15);
      lungo();
    }, DURATA);
  };
  const fine = (interrotto) => {
    _ferma(); _alzato();
    if (verso === 'x' && rilascia) rilascia(interrotto ? 0 : dx);
  };
  el.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) { fine(true); verso = 'y'; return; }
    inizio(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (lungoFatto) return;
    dx = e.touches[0].clientX - x0;
    if (!verso) verso = versoDito(dx, e.touches[0].clientY - y0);
    if (verso) _ferma();
    if (verso === 'x' && trascina) trascina(dx);
  }, { passive: true });
  el.addEventListener('touchend', () => { _toccato = performance.now(); fine(false); });
  el.addEventListener('touchcancel', () => { _toccato = performance.now(); fine(true); });
  // col mouse (computer); quelli finti che iOS manda dopo un tocco si ignorano
  el.addEventListener('mousedown', (e) => { if (performance.now() - _toccato > DOPO_TOCCO) inizio(e.clientX, e.clientY); });
  el.addEventListener('mouseup', _ferma);
  el.addEventListener('mouseleave', _ferma);
  el.addEventListener('click', () => { if (!lungoFatto && !verso && performance.now() >= _muto) tocco(); });
};

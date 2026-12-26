// aspettoAvvio.js — Mette tema, icone e righe su <html> PRIMA che la pagina si disegni (3.96).
// Script classico (non un modulo): i moduli partono dopo il primo disegno. Legge la copia in
// localStorage; la scelta vera sta nel database (aspettoService.js), cosi' viaggia nel backup.
(() => {
  const chiaro = matchMedia('(prefers-color-scheme: light)');
  globalThis.applicaAspetto = () => {
    let a = {};
    try { a = Object.fromEntries((localStorage.getItem('aspetto') || '').split(';').map(x => x.split('='))); } catch { /* memoria non disponibile: tema di base */ }
    const html = document.documentElement;
    html.dataset.tema = a.tema === 'auto' ? (chiaro.matches ? 'giorno' : 'notte') : a.tema || 'notte';
    html.dataset.icone = a.icone || 'uno';
    html.dataset.righe = a.righe || 'comode';
    html.style.setProperty('--vetro', (a.vetro ?? 50) / 100);
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(html).getPropertyValue('--bg').trim();
  };
  chiaro.addEventListener('change', globalThis.applicaAspetto);   // "Automatico": segue il telefono
  globalThis.applicaAspetto();
})();

// salvagente.js — Se l'app non riesce nemmeno a caricarsi, si ripara da sola (4.10).
// Script classico, senza dipendenze: deve funzionare anche quando i moduli sono rotti (e' successo
// con file di due versioni mescolati nella cache: pagina bianca a ogni apertura). Butta solo i
// FILE dell'app e li riscarica; i dati stanno in IndexedDB e non si toccano mai.
addEventListener('load', async () => {
  const FATTO = 'salvagente';
  // `load` aspetta i moduli: se app.js non e' partito adesso, non partira' piu'
  if (globalThis.appCaricata) { try { sessionStorage.removeItem(FATTO); } catch { /* niente memoria */ } return; }
  const scrivi = (t) => { document.getElementById('app-root').innerHTML = `<div class="empty">${t}</div>`; };
  try {
    if (sessionStorage.getItem(FATTO)) throw new Error('gia\' provato');   // una volta sola: mai un giro infinito
    scrivi('Riparo l\'app…');
    // senza rete la cache, anche rotta, e' tutto quello che c'e': non si butta
    if (!(await fetch('./js/core/version.js', { cache: 'no-store' })).ok) throw new Error('rete');
    sessionStorage.setItem(FATTO, '1');
    for (const k of await caches.keys()) if (k.startsWith('finanze-v')) await caches.delete(k);
    location.reload();
  } catch {
    scrivi('L\'app non si è caricata. I dati sono al sicuro.<br>Con la rete attiva, chiudila e riaprila.');
  }
});

// aspettoService.js — Le scelte di aspetto (3.96): tema, icone, righe degli elenchi.
// Vivono nello store 'natura' (come tetto e obiettivi: cosi' viaggiano nel backup), chiave
// '__aspetto', testo "tema=giorno;icone=uno;righe=comode;vetro=50". Una copia in localStorage serve
// solo ad aspettoAvvio.js per colorare la pagina prima che il database sia aperto.

import { dbAdd } from '../core/db.js';
import { state, refreshAll } from '../core/store.js';

export const CHIAVE_ASPETTO = '__aspetto';
export const TEMI = [['notte', 'Notte'], ['rame', 'Rame'], ['giorno', 'Giorno']];
export const ICONE = [['uno', 'Un colore'], ['gruppi', 'Un colore per gruppo']];
export const RIGHE = [['comode', 'Comode'], ['compatte', 'Compatte']];
// Vetro (4.3): da 0 (pieno) a 100 (liquido), a passi di 10; in styles.css diventa --vetro 0..1
export const PASSO_VETRO = 10;
const _VETRI = Array.from({ length: 100 / PASSO_VETRO + 1 }, (_, i) => String(i * PASSO_VETRO));
const _VALIDI = { tema: ['auto', ...TEMI.map(t => t[0])], icone: ICONE.map(t => t[0]), righe: RIGHE.map(t => t[0]), vetro: _VETRI };
const _BASE = { tema: 'notte', icone: 'uno', righe: 'comode', vetro: '50' };

// testo -> scelte: un valore mancante o sconosciuto vale quello di base. Funzione pura.
export const leggiAspetto = (testo) => {
  const a = Object.fromEntries(String(testo || '').split(';').map(x => x.split('=')));
  return Object.fromEntries(Object.keys(_BASE).map(k => [k, _VALIDI[k].includes(a[k]) ? a[k] : _BASE[k]]));
};
export const scriviAspetto = (a) => Object.keys(_BASE).map(k => `${k}=${a[k]}`).join(';');

export const aspetto = () => leggiAspetto(state.natura[CHIAVE_ASPETTO]);

export const impostaAspetto = async (scelta) => {
  await dbAdd('natura', { chiave: CHIAVE_ASPETTO, valore: scriviAspetto({ ...aspetto(), ...scelta }) });
  await refreshAll();
  await allineaAspetto();
};

// All'avvio e dopo un ripristino: vale la scelta nei dati; se non c'e' (backup di prima della
// 3.96) resta quella del telefono, che entra nei dati.
export const allineaAspetto = async () => {
  try {
    if (state.natura[CHIAVE_ASPETTO]) localStorage.setItem('aspetto', scriviAspetto(aspetto()));
    else if (localStorage.getItem('aspetto')) {
      await dbAdd('natura', { chiave: CHIAVE_ASPETTO, valore: scriviAspetto(leggiAspetto(localStorage.getItem('aspetto'))) });
      await refreshAll();
    }
  } catch (e) { console.warn('Aspetto non allineato:', e); }
  globalThis.applicaAspetto?.();
};

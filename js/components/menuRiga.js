// menuRiga.js — Il menu della pressione lunga su un movimento (4.9), come quello dell'iPhone:
// la riga resta in evidenza, il resto si sfoca e accanto compaiono le azioni. Uno solo, per
// Movimenti e Cerca. Il menu di iOS vero e proprio non e' disponibile alle app web.

import { state } from '../core/store.js';
import { escapeHtml } from '../core/utils.js';
import { UI_SVG } from '../core/icons.js';
import { safeWrite } from '../core/db.js';
import { ditoAncoraGiu } from '../core/gesti.js';
import { eUnaTantum, modificaBulk, patchAmmessa } from '../services/movimentiService.js';
import { apriSelettoreCategoria, eliminaMovimento } from './shared.js';

const BORDO = 12, ARIA = 10;

// apri(rotta, params): va al modulo; seleziona(): avvia la selezione; dopo(): ridisegna la lista
export const apriMenuRiga = (riga, id, { apri, seleziona, dopo }) => {
  const m = state.movimenti.find(x => x.id === id);
  if (!m) return;
  const salva = async (patch) => { if (await safeWrite(() => modificaBulk([id], patch), 'Modifica non salvata')) dopo(); };
  const ut = eUnaTantum(m);
  const voci = [
    ['Modifica', UI_SVG.matita, () => apri('modifica', { id })],
    m.tipo !== 'trasferimento' && patchAmmessa(m, { macro: '' }) && ['Categoria', UI_SVG.tag, () => apriSelettoreCategoria(salva, m)],
    ['Duplica', UI_SVG.duplica, () => apri('nuovo', { copia: id })],
    patchAmmessa(m, { unaTantum: !ut }) && [ut ? 'Togli una tantum' : 'Una tantum', UI_SVG.unaTantum, () => salva({ unaTantum: !ut })],
    ['Seleziona', UI_SVG.seleziona, seleziona],
    ['Elimina', UI_SVG.cestino, async () => { if (await eliminaMovimento(id)) dopo(); }],
  ].filter(Boolean);

  const bg = document.createElement('div');
  bg.className = 'menu-bg';
  bg.innerHTML = `<div class="menu-tocco" role="menu">${voci.map(([nome, icona]) =>
    `<button type="button" role="menuitem" class="${nome === 'Elimina' ? 'via' : ''}"><span>${escapeHtml(nome)}</span>${icona}</button>`).join('')}</div>`;
  const copia = riga.cloneNode(true), menu = bg.firstChild, r = riga.getBoundingClientRect();
  copia.removeAttribute('data-mov'); copia.removeAttribute('style');
  copia.setAttribute('aria-hidden', 'true');
  bg.prepend(copia);
  document.body.appendChild(bg);

  // sotto alla riga; se non ci sta, sopra; se non ci sta neanche li', la riga sale quanto serve
  const h = menu.offsetHeight, alto = copia.offsetHeight, stile = getComputedStyle(bg);
  const cima = parseFloat(stile.paddingTop) + BORDO, fondo = innerHeight - parseFloat(stile.paddingBottom) - BORDO;
  const sopra = r.top + alto + ARIA + h > fondo && r.top - ARIA - h >= cima;
  const y = sopra ? r.top : Math.max(cima, Math.min(r.top, fondo - h - ARIA - alto));
  copia.style.top = `${y}px`;
  menu.style.top = `${sopra ? y - ARIA - h : y + alto + ARIA}px`;

  const qui = location.hash;
  const chiudi = () => { window.removeEventListener('hashchange', seCambia); document.removeEventListener('keydown', esc); bg.remove(); };
  const seCambia = () => { if (location.hash !== qui) chiudi(); };
  const esc = (e) => { if (e.key === 'Escape') chiudi(); };
  window.addEventListener('hashchange', seCambia);
  document.addEventListener('keydown', esc);
  bg.addEventListener('click', (e) => {
    if (ditoAncoraGiu()) return;   // il clic del dito che ha aperto il menu
    const b = e.target.closest('[role="menuitem"]');
    chiudi();
    if (b) voci[[...menu.children].indexOf(b)][2]();
  });
};

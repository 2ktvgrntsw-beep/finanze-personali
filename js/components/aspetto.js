// aspetto.js — Altro › Aspetto (3.96): tema, colore delle icone, altezza delle righe, vetro (4.3).
// Ogni scelta si vede subito; le anteprime dei temi usano i colori veri (data-tema).

import { iconaCategoria } from '../services/iconeService.js';
import { TEMI, ICONE, RIGHE, PASSO_VETRO, aspetto, impostaAspetto } from '../services/aspettoService.js';
import { safeWrite } from '../core/db.js';

export const renderAspetto = async (root) => {
  document.getElementById('view-title').textContent = 'Aspetto';
  const a = aspetto();
  const scelta = (chiave, voci) => `<div class="seg-tab">${voci.map(([v, t]) =>
    `<button type="button" data-scelta="${chiave}" data-val="${v}" class="${a[chiave] === v ? 'on' : ''}" aria-pressed="${a[chiave] === v}">${t}</button>`).join('')}</div>`;
  root.innerHTML = `
    <div class="section-lbl"><span>Tema</span></div>
    <div class="temi">${TEMI.map(([v, t]) => `
      <button type="button" class="tema ${a.tema === v ? 'on' : ''}" data-tema="${v}" data-scelta="tema" data-val="${v}" aria-pressed="${a.tema === v}">
        <span class="tema-scena"><i></i><i></i><i></i></span>
        <span class="tema-nome">${t}${a.tema === v ? '<em>✓</em>' : ''}</span>
      </button>`).join('')}</div>
    <div class="card menu u-mt-12">
      <label class="menu-riga"><div class="mt">Automatico<small>Giorno o Notte, come l'iPhone</small></div><input type="checkbox" class="sw" id="tema-auto" ${a.tema === 'auto' ? 'checked' : ''}></label>
    </div>
    <div class="section-lbl"><span>Effetto vetro</span></div>
    <label class="card vetro-riga"><span>Pieno</span><input type="range" id="vetro" min="0" max="100" step="${PASSO_VETRO}" value="${a.vetro}" aria-label="Effetto vetro"><span>Liquido</span></label>
    <div class="section-lbl"><span>Icone delle categorie</span></div>
    ${scelta('icone', ICONE)}
    <div class="section-lbl"><span>Righe degli elenchi</span></div>
    ${scelta('righe', RIGHE)}
    <div class="section-lbl"><span>Esempio</span></div>
    <div>${[['Bolletta', 'Casa', 'Utenze', '−60,00 €'], ['Benzina', 'Trasporti', 'Carburante', '−40,00 €'], ['Hotel', 'Viaggi', 'Vacanze', '−90,00 €']].map(([d, m, c, imp]) => `
      <div class="mov u-cur-default"><div class="ic">${iconaCategoria(m, c)}</div><div class="body"><div class="d1">${d}</div><div class="d2"><span class="cls">${c}</span></div></div><div class="amt sp num">${imp}</div></div>`).join('')}</div>
  `;
  const imposta = async (patch) => {
    if (await safeWrite(() => impostaAspetto(patch), 'Aspetto non salvato') !== false) await renderAspetto(root);
  };
  root.querySelectorAll('[data-scelta]').forEach(b => b.addEventListener('click', () => imposta({ [b.dataset.scelta]: b.dataset.val })));
  // mentre si trascina si vede subito; si salva quando si lascia
  const vetro = root.querySelector('#vetro');
  vetro.addEventListener('input', () => document.documentElement.style.setProperty('--vetro', vetro.value / 100));
  vetro.addEventListener('change', () => imposta({ vetro: vetro.value }));
  // spento l'automatico resta il tema che si sta vedendo
  root.querySelector('#tema-auto').addEventListener('change', (e) => imposta({ tema: e.target.checked ? 'auto' : document.documentElement.dataset.tema }));
};

// confronto.js — scheda "Confronta" di Analisi (3.81): come sono cambiate le abitudini
// di spesa fra due periodi. I calcoli stanno in confrontoService.

import { state } from '../core/store.js';
import { fmtEUR0, escapeHtml, todayISO, fmtGiornoMese, fmtMeseAnno } from '../core/utils.js';
import { apriSheet, rigaMovimentoHTML } from './shared.js';
import { eUnaTantum } from '../services/movimentiService.js';
import {
  anniConfrontabili, periodiConfronto, periodoIncompleto, confrontoAbitudini,
} from '../services/confrontoService.js';

let _modo = 'anni';
let _annoA = null, _annoB = null;
let _tutte = false;
const RIGHE_INIZIALI = 8;

const _segno = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmtEUR0(Math.abs(n));
const _intervallo = (p) => `${fmtMeseAnno(p.da)} – ${fmtMeseAnno(p.a)}`;

const _nomi = (oggi) => {
  if (_modo === '12mesi') return ['12 mesi prima', 'Ultimi 12 mesi'];
  if (_modo === 'mese') { const p = periodiConfronto('mese', {}, oggi); return [fmtMeseAnno(p.A.da), fmtMeseAnno(p.B.da)]; }
  return [_annoA, _annoB];
};

// "1.520 € · 29 × 52 €": totale, quante volte e quanto in media ogni volta
const _lato = (tot, n, media) => (n ? `${fmtEUR0(tot)} · ${n} × ${fmtEUR0(media)}` : '—');

const _barra = (seg) => {
  const tot = seg.reduce((t, s) => t + s.v, 0) || 1;
  return `<div class="cf-barra">${seg.filter(s => s.v > 0).map(s =>
    `<span style="width:${(s.v / tot * 100).toFixed(1)}%;background:${s.colore}"></span>`).join('')}</div>`;
};

export const confrontoSezioneHTML = () => {
  const oggi = todayISO();
  const anni = anniConfrontabili(oggi);
  if (anni.length < 1) return '<div class="empty">Nessuna spesa da confrontare</div>';
  const Y = oggi.slice(0, 4);
  if (!_annoB || !anni.includes(_annoB)) _annoB = anni.includes(Y) ? Y : anni[anni.length - 1];
  if (!_annoA || !anni.includes(_annoA)) _annoA = anni[Math.max(0, anni.indexOf(_annoB) - 1)];

  const { A, B } = periodiConfronto(_modo, { annoA: _annoA, annoB: _annoB }, oggi);
  const r = confrontoAbitudini(A, B);
  const [nA, nB] = _nomi(oggi);
  const incompleto = periodoIncompleto(A);
  const righe = _tutte ? r.categorie : r.categorie.slice(0, RIGHE_INIZIALI);
  const opz = (sel) => anni.map(a => `<option value="${a}" ${a === sel ? 'selected' : ''}>${a}</option>`).join('');
  const intervalloStesso = _modo === 'anni' && A.a.slice(5) !== '12-31';

  return `
    <div class="seg-tab u-mb-10" id="cf-modo">
      <button data-m="anni" class="${_modo === 'anni' ? 'on' : ''}">Anni</button>
      <button data-m="12mesi" class="${_modo === '12mesi' ? 'on' : ''}">12 mesi</button>
      <button data-m="mese" class="${_modo === 'mese' ? 'on' : ''}">Mese</button>
    </div>
    ${_modo === 'anni' ? `
    <div class="cf-anni">
      <select id="cf-a" class="sheet-input" aria-label="Primo anno">${opz(_annoA)}</select>
      <span class="cf-freccia">→</span>
      <select id="cf-b" class="sheet-input" aria-label="Secondo anno">${opz(_annoB)}</select>
    </div>` : ''}
    <div class="meta u-mb-10">${_modo === 'anni' ? (intervalloStesso ? `Dal 1 gen al ${fmtGiornoMese(B.a)}` : 'Anni interi') : _modo === 'mese' ? `Fino al ${fmtGiornoMese(B.a)}` : `${_intervallo(A)} → ${_intervallo(B)}`}${incompleto ? ' · primo periodo con dati parziali' : ''}</div>

    <div class="card cf-tot">
      <div><span class="lbl2">${escapeHtml(nA)}</span><b class="num">${fmtEUR0(r.totA)}</b></div>
      <div class="cf-freccia">→</div>
      <div><span class="lbl2">${escapeHtml(nB)}</span><b class="num">${fmtEUR0(r.totB)}</b></div>
      ${r.pct != null && !incompleto ? `<span class="delta ${r.pct > 0 ? 'ko' : r.pct < 0 ? 'ok' : 'u-c-txtm3'} num">${r.pct > 0 ? '+' : ''}${r.pct}%</span>` : ''}
    </div>

    <div class="section-lbl"><span>Cosa è cambiato</span></div>
    <div class="card u-p-4-14">
      <div class="cf-r3 cf-testa"><span>${escapeHtml(nA)}</span><span>${escapeHtml(nB)}</span></div>
      ${righe.length ? righe.map(c => `
        <div class="cf-riga" data-cf="${escapeHtml(c.macro)}|${escapeHtml(c.cat)}" role="button">
          <div class="cf-r1"><span class="cf-nome">${escapeHtml(c.cat || c.macro)}</span><b class="num ${c.diff > 0 ? 'u-c-down' : c.diff < 0 ? 'u-c-up' : ''}">${_segno(c.diff)}</b></div>
          <div class="cf-r2">${escapeHtml(c.macro)} · <span class="cf-motivo">${c.motivo}</span></div>
          <div class="cf-r3 num"><span>${_lato(c.totA, c.nA, c.mediaA)}</span><span>${_lato(c.totB, c.nB, c.mediaB)}</span></div>
        </div>`).join('') : '<div class="empty u-p-8-0">Nessuna spesa</div>'}
      ${!_tutte && r.categorie.length > RIGHE_INIZIALI ? `<button class="cf-altre" id="cf-tutte">Mostra tutte (${r.categorie.length})</button>` : ''}
    </div>

    <div class="section-lbl"><span>Peso delle macro</span></div>
    <div class="card">
      <div class="cf-bl"><span class="lbl2">${escapeHtml(nA)}</span>${_barra(r.composizione.A)}</div>
      <div class="cf-bl"><span class="lbl2">${escapeHtml(nB)}</span>${_barra(r.composizione.B)}</div>
      <div class="cf-leg">${r.composizione.B.map((s, i) => `
        <div><span><i style="background:${s.colore}"></i>${escapeHtml(s.nome)}</span><b class="num">${(r.composizione.A[i] || {}).pct ?? 0}% → ${s.pct}%</b></div>`).join('')}
      </div>
    </div>

    ${r.natura.A.desideri != null && r.natura.B.desideri != null ? `
    <div class="section-lbl"><span>Bisogni e desideri</span></div>
    <div class="card cf-nat">
      <div><span class="lbl2">Bisogni</span><b class="num">${r.natura.A.bisogni}% → ${r.natura.B.bisogni}%</b></div>
      <div><span class="lbl2">Desideri</span><b class="num">${r.natura.A.desideri}% → ${r.natura.B.desideri}%</b></div>
    </div>` : ''}`;
};

export const bindConfronto = (body, rerender) => {
  body.querySelectorAll('#cf-modo button').forEach(b => b.addEventListener('click', () => { _modo = b.dataset.m; _tutte = false; rerender(); }));
  const a = body.querySelector('#cf-a'), b = body.querySelector('#cf-b');
  if (a) a.addEventListener('change', () => { _annoA = a.value; rerender(); });
  if (b) b.addEventListener('change', () => { _annoB = b.value; rerender(); });
  const tutte = body.querySelector('#cf-tutte');
  if (tutte) tutte.addEventListener('click', () => { _tutte = true; rerender(); });
  body.querySelectorAll('[data-cf]').forEach(el => el.addEventListener('click', () => {
    const [macro, cat] = el.dataset.cf.split('|');
    _dettaglio(macro, cat);
  }));
};

// I movimenti della categoria nei due periodi, uno sotto l'altro
const _dettaglio = (macro, cat) => {
  const oggi = todayISO();
  const { A, B } = periodiConfronto(_modo, { annoA: _annoA, annoB: _annoB }, oggi);
  const [nA, nB] = _nomi(oggi);
  const lista = (p) => state.movimenti
    .filter(m => m.tipo === 'spesa' && (m.macro || '') === macro && (m.cat || '') === cat && m.data >= p.da && m.data <= p.a && !eUnaTantum(m))
    .sort((x, y) => y.data.localeCompare(x.data));
  const blocco = (nome, movs) => `
    <div class="section-lbl u-p-8-0"><span>${escapeHtml(nome)}</span><span class="num">${movs.length}</span></div>
    ${movs.length ? movs.map(rigaMovimentoHTML).join('') : '<div class="meta u-p-8-0">Nessuna spesa</div>'}`;
  apriSheet(cat || macro, blocco(nB, lista(B)) + blocco(nA, lista(A)), () => {});
};

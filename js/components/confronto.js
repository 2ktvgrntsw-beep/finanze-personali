// confronto.js — scheda "Confronta" di Analisi (3.81, rifatta nella 3.98): spese ed entrate
// di due periodi a confronto. I calcoli stanno in confrontoService.

import { fmtEUR0, escapeHtml, todayISO, fmtGiornoMese, fmtMeseAnno, conta, nomeMese, scalaTonda } from '../core/utils.js';
import { navigate } from '../core/router.js';
import { dettaglioGraficoHTML } from '../core/sparkline.js';
import { iconaCategoria } from '../services/iconeService.js';
import { apriSheet, rigaMovimentoHTML, grigliaBarreHTML } from './shared.js';
import {
  anniConfrontabili, periodiConfronto, periodoIncompleto, confrontoAbitudini,
  riepilogoConfronto, mesiConfronto, dettaglioConfronto,
} from '../services/confrontoService.js';

let _modo = 'anni';
let _tipo = 'spesa';       // 'spesa' | 'entrata'
let _annoA = null, _annoB = null;
let _tutte = new Set();    // elenchi aperti per intero: 'salite', 'scese'
const RIGHE_INIZIALI = 5;
const ALT = 116;           // altezza del grafico fino alla linea piu' alta

const _segno = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmtEUR0(Math.abs(n));
// salire e' un bene per le entrate, un male per le spese
const _colore = (diff, salireBene) => (!Math.round(diff) ? 'u-c-txtm3' : (diff > 0) === salireBene ? 'u-c-up' : 'u-c-down');
const _periodi = () => periodiConfronto(_modo, { annoA: _annoA, annoB: _annoB }, todayISO());

// Nomi brevi dei due periodi: stanno nelle colonne e accanto alle barre
const _nomi = ({ A, B }) => (_modo === 'anni' ? [_annoA, _annoB]
  : _modo === 'mese' ? [fmtMeseAnno(A.da), fmtMeseAnno(B.da)] : ['Prima', 'Ora']);

const _date = ({ A, B }) => {
  if (_modo === 'anni') return A.a.slice(5) === '12-31' ? 'Anni interi' : `Dal 1 gen al ${fmtGiornoMese(B.a)}`;
  if (_modo === 'mese') return `Dal 1 al ${fmtGiornoMese(B.a)}`;
  return `Ora: ${fmtGiornoMese(B.da)} ${B.da.slice(0, 4)} – ${fmtGiornoMese(B.a)} ${B.a.slice(0, 4)}`;
};

// Tabella "voce · prima · dopo · differenza"
const _testa = (nA, nB) => `<div class="cf-t testa"><span></span><i>${escapeHtml(nA)}</i><i>${escapeHtml(nB)}</i><i>Diff.</i></div>`;
const _rigaT = (nome, r, salireBene) => `<div class="cf-t num"><span>${escapeHtml(nome)}</span><i>${fmtEUR0(r.a)}</i><b>${fmtEUR0(r.b)}</b><b class="${_colore(r.diff, salireBene)}">${_segno(r.diff)}</b></div>`;

// "più cari · in media 51 €, prima 26 €": il motivo coi numeri che lo spiegano
const _perche = (c) => {
  if (c.motivo === 'nuova') return `nuova · ${conta(c.nB, 'volta', 'volte')}`;
  if (c.motivo === 'sparita') return `sparita · prima ${conta(c.nA, 'volta', 'volte')}`;
  if (c.motivo === 'quasi uguale' || c.motivo.includes(',')) return c.motivo;
  return c.motivo.includes('spesso')
    ? `${c.motivo} · ${conta(c.nB, 'volta', 'volte')}, prima ${c.nA}`
    : `${c.motivo} · in media ${fmtEUR0(c.mediaB)}, prima ${fmtEUR0(c.mediaA)}`;
};

const _riga = (c, nA, nB) => {
  const max = Math.max(c.totA, c.totB) || 1;
  const lato = (nome, v, cls) => `<div class="cf-lato num ${cls}"><span>${escapeHtml(nome)}</span><div>${v > 0 ? `<i style="width:${(v / max * 100).toFixed(1)}%"></i>` : ''}</div><b>${fmtEUR0(v)}</b></div>`;
  return `<div class="cf-riga" data-cf="${escapeHtml(c.macro)}|${escapeHtml(c.cat)}" role="button">
    <div class="cf-ic">${iconaCategoria(c.macro, c.cat)}</div>
    <div>
      <div class="cf-r1"><span class="cf-nome">${escapeHtml(c.cat || c.macro)}</span><b class="num ${_colore(c.diff, _tipo === 'entrata')}">${_segno(c.diff)}</b></div>
      <div class="cf-r2">${_perche(c)}</div>
      ${lato(nA, c.totA, '')}${lato(nB, c.totB, 'ora')}
    </div>
  </div>`;
};

const _elenco = (chiave, titolo, { voci, tot }, nA, nB) => {
  if (!voci.length) return '';
  const viste = _tutte.has(chiave) ? voci : voci.slice(0, RIGHE_INIZIALI);
  return `
    <div class="section-lbl"><span>${titolo}</span><span class="num ${_colore(tot, _tipo === 'entrata')}">${_segno(tot)}</span></div>
    <div class="card u-p-4-14">
      ${viste.map(c => _riga(c, nA, nB)).join('')}
      ${viste.length < voci.length ? `<button class="cf-altre" data-tutte="${chiave}">Mostra tutte (${voci.length})</button>` : ''}
    </div>`;
};

const _barra = (seg) => {
  const tot = seg.reduce((t, s) => t + s.v, 0) || 1;
  return `<div class="cf-barra">${seg.filter(s => s.v > 0).map(s =>
    `<span style="width:${(s.v / tot * 100).toFixed(1)}%;background:${s.colore}"></span>`).join('')}</div>`;
};

const _mesiHTML = (mesi, nA, nB) => {
  const scala = scalaTonda(0, Math.max(1, ...mesi.flatMap(m => [m.a, m.b])));
  const h = (v) => Math.round(Math.max(0, v) / scala.max * ALT);
  return `
    <div class="section-lbl"><span>Mese per mese</span></div>
    <div class="card" id="cf-mesi">
      <div class="cf-punti"><span><i></i>${nA}</span><span><i></i>${nB}</span></div>
      <div class="ebars-area">${grigliaBarreHTML(scala, ALT)}${mesi.map((m, i) => `
        <div class="escol" data-cf-mese="${i}">
          <div class="cf-coppia"><i style="height:${h(m.a)}px"></i><i style="height:${h(m.b)}px"></i></div>
          <div class="eslbl">${nomeMese(m.mese).slice(0, 3).toLowerCase()}</div>
        </div>`).join('')}
      </div>
      <div class="ebar-detail"></div>
    </div>`;
};

export const confrontoSezioneHTML = () => {
  const oggi = todayISO();
  const anni = anniConfrontabili(oggi);
  if (anni.length < 1) return '<div class="empty">Nessun movimento da confrontare</div>';
  const Y = oggi.slice(0, 4);
  if (!_annoB || !anni.includes(_annoB)) _annoB = anni.includes(Y) ? Y : anni[anni.length - 1];
  if (!_annoA || !anni.includes(_annoA)) _annoA = anni[Math.max(0, anni.indexOf(_annoB) - 1)];

  const p = _periodi(), { A, B } = p;
  const [nA, nB] = _nomi(p);
  const s = riepilogoConfronto(A, B);
  const r = confrontoAbitudini(A, B, _tipo);
  const entrate = _tipo === 'entrata';
  const ut = s.unaTantum[_tipo];
  const opz = (sel) => anni.map(a => `<option value="${a}" ${a === sel ? 'selected' : ''}>${a}</option>`).join('');
  const nat = r.natura && r.natura.A.desideri != null && r.natura.B.desideri != null ? r.natura : null;
  const seg = (id, voci, sel) => `<div class="seg-tab u-mb-10" id="${id}">${voci.map(([v, n]) =>
    `<button data-m="${v}" class="${v === sel ? 'on' : ''}">${n}</button>`).join('')}</div>`;

  return `
    ${seg('cf-modo', [['anni', 'Anni'], ['12mesi', '12 mesi'], ['mese', 'Mese']], _modo)}
    ${_modo === 'anni' ? `
    <div class="cf-anni">
      <select id="cf-a" class="sheet-input" aria-label="Primo anno">${opz(_annoA)}</select>
      <span class="cf-freccia">→</span>
      <select id="cf-b" class="sheet-input" aria-label="Secondo anno">${opz(_annoB)}</select>
    </div>` : ''}
    <div class="meta u-mb-10">${_date(p)}${periodoIncompleto(A) ? ' · primo periodo con dati parziali' : ''}</div>

    <div class="card cf-tot">
      ${_testa(nA, nB)}
      ${_rigaT('Entrate', s.entrate, true)}
      ${_rigaT('Spese', s.spese, false)}
      ${_rigaT('Resta', s.resta, true)}
    </div>

    ${seg('cf-tipo', [['spesa', 'Spese'], ['entrata', 'Entrate']], _tipo)}
    ${ut.a || ut.b ? `<div class="meta u-mb-10">Una tantum escluse: ${fmtEUR0(ut.a)} → ${fmtEUR0(ut.b)}</div>` : ''}
    ${r.categorie.length ? '' : `<div class="empty">Nessuna ${entrate ? 'entrata' : 'spesa'}</div>`}
    ${_elenco('salite', entrate ? 'Entra di più' : 'Spendi di più', r.salite, nA, nB)}
    ${_elenco('scese', entrate ? 'Entra di meno' : 'Spendi di meno', r.scese, nA, nB)}
    ${_modo === 'anni' && r.categorie.length ? _mesiHTML(mesiConfronto(A, B, _tipo), nA, nB) : ''}

    ${r.categorie.length ? `
    <div class="section-lbl"><span>${entrate ? 'Da dove arrivano' : 'Dove vanno'}</span></div>
    <div class="card">
      <div class="cf-bl"><span class="lbl2">${escapeHtml(nA)}</span>${_barra(r.composizione.A)}</div>
      <div class="cf-bl"><span class="lbl2">${escapeHtml(nB)}</span>${_barra(r.composizione.B)}</div>
      <div class="cf-leg">${r.composizione.B.map((x, i) => `
        <div><span><i style="background:${x.colore}"></i>${escapeHtml(x.nome)}</span><b class="num">${(r.composizione.A[i] || {}).pct ?? 0}% → ${x.pct}%</b></div>`).join('')}
        ${nat ? `<div class="cf-stacco"><span>Bisogni</span><b class="num">${nat.A.bisogni}% → ${nat.B.bisogni}%</b></div>
        <div><span>Desideri</span><b class="num">${nat.A.desideri}% → ${nat.B.desideri}%</b></div>` : ''}
      </div>
    </div>` : ''}`;
};

export const bindConfronto = (body, rerender) => {
  const seg = (id, fai) => body.querySelectorAll(`#${id} button`).forEach(b => b.addEventListener('click', () => { fai(b.dataset.m); _tutte = new Set(); rerender(); }));
  seg('cf-modo', (v) => { _modo = v; });
  seg('cf-tipo', (v) => { _tipo = v; });
  // scegliere da un lato l'anno che sta gia' dall'altro li scambia
  const a = body.querySelector('#cf-a'), b = body.querySelector('#cf-b');
  if (a) a.addEventListener('change', () => { if (a.value === _annoB) _annoB = _annoA; _annoA = a.value; rerender(); });
  if (b) b.addEventListener('change', () => { if (b.value === _annoA) _annoA = _annoB; _annoB = b.value; rerender(); });
  body.querySelectorAll('[data-tutte]').forEach(el => el.addEventListener('click', () => { _tutte.add(el.dataset.tutte); rerender(); }));
  body.querySelectorAll('[data-cf]').forEach(el => el.addEventListener('click', () => _dettaglio(...el.dataset.cf.split('|'))));

  const graf = body.querySelector('#cf-mesi');
  if (graf) {
    const { A, B } = _periodi(), mesi = mesiConfronto(A, B, _tipo);
    const scegli = (i) => {
      graf.querySelectorAll('.escol').forEach((c, j) => c.classList.toggle('sel', j === i));
      const m = mesi[i];
      graf.querySelector('.ebar-detail').innerHTML = dettaglioGraficoHTML(nomeMese(m.mese), _segno(m.b - m.a), [
        { nome: _annoA, valore: fmtEUR0(m.a), colore: 'var(--txt-3)' }, { nome: _annoB, valore: fmtEUR0(m.b), colore: 'var(--accent)' }]);
    };
    graf.querySelectorAll('[data-cf-mese]').forEach(el => el.addEventListener('click', () => scegli(Number(el.dataset.cfMese))));
    scegli(mesi.length - 1);
  }
};

// Una categoria nei due periodi: numeri, sottocategorie, movimenti
const _dettaglio = (macro, cat) => {
  const p = _periodi();
  const [nA, nB] = _nomi(p);
  const d = dettaglioConfronto(p.A, p.B, _tipo, macro, cat);
  const c = confrontoAbitudini(p.A, p.B, _tipo).categorie.find(x => x.macro === macro && x.cat === cat);
  const bene = _tipo === 'entrata';
  const blocco = (nome, movs) => `
    <div class="section-lbl u-p-8-0"><span>${escapeHtml(nome)}</span><span class="num">${movs.length}</span></div>
    ${movs.length ? movs.map(rigaMovimentoHTML).join('') : '<div class="meta u-p-8-0">Nessun movimento</div>'}`;
  apriSheet(cat || macro, `
    ${_testa(nA, nB)}
    ${_rigaT('Totale', { a: c.totA, b: c.totB, diff: c.diff }, bene)}
    <div class="cf-t num"><span>Volte</span><i>${c.nA}</i><b>${c.nB}</b><b>${c.nB > c.nA ? '+' : c.nB < c.nA ? '−' : ''}${Math.abs(c.nB - c.nA)}</b></div>
    ${_rigaT('In media', { a: c.mediaA, b: c.mediaB, diff: c.mediaB - c.mediaA }, bene)}
    ${d.sub.length > 1 ? `<div class="section-lbl u-p-8-0"><span>Sottocategorie</span></div>${d.sub.map(x => _rigaT(x.nome || 'Senza', x, bene)).join('')}` : ''}
    ${blocco(nB, d.movB)}${blocco(nA, d.movA)}`, (sheet) => {
    sheet.querySelectorAll('[data-mov]').forEach(el => el.addEventListener('click', () => navigate('modifica', { id: el.dataset.mov })));
  });
};

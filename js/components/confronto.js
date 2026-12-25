// confronto.js — scheda "Confronta" di Analisi (3.81, rifatta nella 3.98, piu' anni dalla 3.99):
// spese ed entrate di due periodi, o di 2-4 anni. I calcoli stanno in confrontoService.

import { fmtEUR0, escapeHtml, todayISO, fmtGiornoMese, fmtMeseAnno, fmtNum, conta, nomeMese, scalaTonda, toast } from '../core/utils.js';
import { navigate } from '../core/router.js';
import { dettaglioGraficoHTML } from '../core/sparkline.js';
import { iconaCategoria } from '../services/iconeService.js';
import { apriSheet, rigaMovimentoHTML, grigliaBarreHTML } from './shared.js';
import {
  anniConfrontabili, periodiConfronto, periodoIncompleto, confrontoAbitudini,
  riepilogoConfronto, mesiConfronto, dettaglioConfronto, cambiaAnno, anniPredefiniti, MIN_ANNI, MAX_ANNI,
} from '../services/confrontoService.js';

let _modo = 'anni';
let _tipo = 'spesa';       // 'spesa' | 'entrata'
let _anni = [];           // gli anni scelti, dal piu' vecchio
let _tutte = new Set();    // elenchi aperti per intero: 'salite', 'scese', 'oscillanti'
const RIGHE_INIZIALI = 5;
const ALT = 116;           // altezza del grafico fino alla linea piu' alta

const _segno = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmtEUR0(Math.abs(n));
// salire e' un bene per le entrate, un male per le spese
const _colore = (diff, salireBene) => (!Math.round(diff) ? 'u-c-txtm3' : (diff > 0) === salireBene ? 'u-c-up' : 'u-c-down');
const _periodi = () => periodiConfronto(_modo, _anni, todayISO());
const _ultimo = (v) => v[v.length - 1];

// Nomi brevi dei periodi: stanno nelle colonne e accanto alle barre
const _nomi = (periodi) => (_modo === 'anni' ? _anni
  : _modo === 'mese' ? periodi.map(p => fmtMeseAnno(p.da)) : ['Prima', 'Ora']);

const _date = (periodi) => {
  const B = _ultimo(periodi);
  if (_modo === 'anni') return B.a.slice(5) === '12-31' ? 'Anni interi' : `Dal 1 gen al ${fmtGiornoMese(B.a)}`;
  if (_modo === 'mese') return `Dal 1 al ${fmtGiornoMese(B.a)}`;
  return `Ora: ${fmtGiornoMese(B.da)} ${B.da.slice(0, 4)} – ${fmtGiornoMese(B.a)} ${B.a.slice(0, 4)}`;
};

// Tabella "voce · un valore per periodo"; con due periodi anche la differenza. Da tre in su
// lo spazio e' poco: niente differenza e il simbolo € una volta sola, in testa.
const _rigaT = (nome, valori, { fmt = fmtEUR0, diff = '' } = {}) => `<div class="cf-t c${valori.length} num"><span>${escapeHtml(nome)}</span>${valori.map((v, i) =>
  (i === valori.length - 1 ? `<b>${fmt(v)}</b>` : `<i>${fmt(v)}</i>`)).join('')}${valori.length === 2 ? diff : ''}</div>`;
const _testa = (nomi) => `<div class="cf-t c${nomi.length} testa"><span>${nomi.length > 2 ? '€' : ''}</span>${nomi.map(n => `<i>${escapeHtml(n)}</i>`).join('')}${nomi.length === 2 ? '<i>Diff.</i>' : ''}</div>`;
const _rigaE = (nome, valori, salireBene) => {
  const d = _ultimo(valori) - valori[0];
  return _rigaT(nome, valori, { fmt: valori.length > 2 ? (v) => fmtNum(Math.round(v)) : fmtEUR0, diff: `<b class="${_colore(d, salireBene)}">${_segno(d)}</b>` });
};

// "più cari · media 51 €, prima 26 €": il motivo coi numeri che lo spiegano. Con piu'
// anni "prima" diventa l'anno di partenza: "media 51 €, 26 € nel 2023".
const _perche = (c, nomi) => {
  if (c.oscilla) return `tra ${fmtEUR0(Math.min(...c.tot))} e ${fmtEUR0(Math.max(...c.tot))}`;
  const prima = (v) => (nomi.length > 2 ? `${v} nel ${nomi[0]}` : `prima ${v}`);
  const nA = c.n[0], nB = _ultimo(c.n);
  if (c.motivo === 'nuova') return `nuova · ${conta(nB, 'volta', 'volte')}`;
  if (c.motivo === 'sparita') return `sparita · ${prima(conta(nA, 'volta', 'volte'))}`;
  if (c.motivo === 'quasi uguale' || c.motivo.includes(',')) return c.motivo;
  return c.motivo.includes('spesso')
    ? `${c.motivo} · ${conta(nB, 'volta', 'volte')}, ${prima(nA)}`
    : `${c.motivo} · media ${fmtEUR0(_ultimo(c.media))}, ${prima(fmtEUR0(c.media[0]))}`;
};

const _riga = (c, nomi) => {
  const max = Math.max(...c.tot) || 1;
  return `<div class="cf-riga" data-cf="${escapeHtml(c.macro)}|${escapeHtml(c.cat)}" role="button">
    <div class="cf-ic">${iconaCategoria(c.macro, c.cat)}</div>
    <div>
      <div class="cf-r1"><span class="cf-nome">${escapeHtml(c.cat || c.macro)}</span><b class="num ${_colore(c.diff, _tipo === 'entrata')}">${_segno(c.diff)}</b></div>
      <div class="cf-r2">${_perche(c, nomi)}</div>
      ${c.tot.map((v, i) => `<div class="cf-lato num ${i === c.tot.length - 1 ? 'ora' : ''}"><span>${escapeHtml(nomi[i])}</span><div>${v > 0 ? `<i style="width:${(v / max * 100).toFixed(1)}%"></i>` : ''}</div><b>${fmtEUR0(v)}</b></div>`).join('')}
    </div>
  </div>`;
};

const _elenco = (chiave, titolo, { voci, tot }, nomi) => {
  if (!voci.length) return '';
  const viste = _tutte.has(chiave) ? voci : voci.slice(0, RIGHE_INIZIALI);
  return `
    <div class="section-lbl"><span>${titolo}</span><span class="num ${_colore(tot, _tipo === 'entrata')}">${_segno(tot)}</span></div>
    <div class="card u-p-4-14">
      ${viste.map(c => _riga(c, nomi)).join('')}
      ${viste.length < voci.length ? `<button class="cf-altre" data-tutte="${chiave}">Mostra tutte (${voci.length})</button>` : ''}
    </div>`;
};

// la composizione nel periodo `i`
const _barra = (seg, i) => {
  const tot = seg.reduce((t, s) => t + s.tot[i], 0) || 1;
  return `<div class="cf-barra">${seg.filter(s => s.tot[i] > 0).map(s =>
    `<span style="width:${(s.tot[i] / tot * 100).toFixed(1)}%;background:${s.colore}"></span>`).join('')}</div>`;
};
const _quote = (nome, pct) => `<span>${nome}</span><b class="num">${pct.map(p => `${p}%`).join(' → ')}</b>`;

const _mesiHTML = (mesi, [nA, nB]) => {
  const scala = scalaTonda(0, Math.max(1, ...mesi.flatMap(m => m.tot)));
  const h = (v) => Math.round(Math.max(0, v) / scala.max * ALT);
  return `
    <div class="section-lbl"><span>Mese per mese</span></div>
    <div class="card" id="cf-mesi">
      <div class="cf-punti"><span><i></i>${nA}</span><span><i></i>${nB}</span></div>
      <div class="ebars-area">${grigliaBarreHTML(scala, ALT)}${mesi.map((m, i) => `
        <div class="escol" data-cf-mese="${i}">
          <div class="cf-coppia">${m.tot.map(v => `<i style="height:${h(v)}px"></i>`).join('')}</div>
          <div class="eslbl">${nomeMese(m.mese).slice(0, 3).toLowerCase()}</div>
        </div>`).join('')}
      </div>
      <div class="ebar-detail"></div>
    </div>`;
};

export const confrontoSezioneHTML = () => {
  const oggi = todayISO();
  const anni = anniConfrontabili(oggi);
  if (anni.length < MIN_ANNI) return '<div class="empty">Nessun movimento da confrontare</div>';
  // all'inizio, e se un anno scelto non c'e' piu': gli ultimi due
  if (_anni.length < MIN_ANNI || !_anni.every(a => anni.includes(a))) _anni = anniPredefiniti(anni);

  const periodi = _periodi(), nomi = _nomi(periodi);
  const s = riepilogoConfronto(periodi);
  const r = confrontoAbitudini(periodi, _tipo);
  const entrate = _tipo === 'entrata';
  const ut = s.unaTantum[_tipo];
  const dal = nomi.length > 2 ? ` dal ${nomi[0]}` : '';
  const seg = (id, voci, sel) => `<div class="seg-tab u-mb-10" id="${id}">${voci.map(([v, n]) =>
    `<button data-m="${v}" class="${v === sel ? 'on' : ''}">${n}</button>`).join('')}</div>`;

  return `
    ${seg('cf-modo', [['anni', 'Anni'], ['12mesi', '12 mesi'], ['mese', 'Mese']], _modo)}
    ${_modo === 'anni' ? `
    <div class="cf-anni" id="cf-anni">${anni.map(a =>
    `<button data-anno="${a}" class="${_anni.includes(a) ? 'on' : ''}" aria-pressed="${_anni.includes(a)}">${a}</button>`).join('')}</div>` : ''}
    <div class="meta u-mb-10">${_date(periodi)}${periodoIncompleto(periodi[0]) ? ' · primo periodo con dati parziali' : ''}</div>

    <div class="card cf-tot">
      ${_testa(nomi)}
      ${_rigaE('Entrate', s.entrate, true)}
      ${_rigaE('Spese', s.spese, false)}
      ${_rigaE('Resta', s.resta, true)}
    </div>

    ${seg('cf-tipo', [['spesa', 'Spese'], ['entrata', 'Entrate']], _tipo)}
    ${ut.some(Boolean) ? `<div class="meta u-mb-10">Una tantum escluse: ${ut.map((v, i) => (v ? `${fmtEUR0(v)} (${escapeHtml(nomi[i])})` : '')).filter(Boolean).join(', ')}</div>` : ''}
    ${r.categorie.length ? '' : `<div class="empty">Nessuna ${entrate ? 'entrata' : 'spesa'}</div>`}
    ${_elenco('salite', (entrate ? 'Entra di più' : 'Spendi di più') + dal, r.salite, nomi)}
    ${_elenco('scese', (entrate ? 'Entra di meno' : 'Spendi di meno') + dal, r.scese, nomi)}
    ${_elenco('oscillanti', 'Su e giù', r.oscillanti, nomi)}
    ${_modo === 'anni' && nomi.length === 2 && r.categorie.length ? _mesiHTML(mesiConfronto(periodi, _tipo), nomi) : ''}

    ${r.categorie.length ? `
    <div class="section-lbl"><span>${entrate ? 'Da dove arrivano' : 'Dove vanno'}</span></div>
    <div class="card">
      ${nomi.map((n, i) => `<div class="cf-bl"><span class="lbl2">${escapeHtml(n)}</span>${_barra(r.composizione, i)}</div>`).join('')}
      <div class="cf-leg">${r.composizione.map(x => `<div>${_quote(`<i style="background:${x.colore}"></i>${escapeHtml(x.nome)}`, x.pct)}</div>`).join('')}
        ${r.natura ? `<div class="cf-stacco">${_quote('Bisogni', r.natura.map(n => n.bisogni))}</div>
        <div>${_quote('Desideri', r.natura.map(n => n.desideri))}</div>` : ''}
      </div>
    </div>` : ''}`;
};

export const bindConfronto = (body, rerender) => {
  const seg = (id, fai) => body.querySelectorAll(`#${id} button`).forEach(b => b.addEventListener('click', () => { fai(b.dataset.m); _tutte = new Set(); rerender(); }));
  seg('cf-modo', (v) => { _modo = v; });
  seg('cf-tipo', (v) => { _tipo = v; });
  body.querySelectorAll('#cf-anni button').forEach(b => b.addEventListener('click', () => {
    const nuovi = cambiaAnno(_anni, b.dataset.anno);
    if (!nuovi) { toast(_anni.length === MAX_ANNI ? `Al massimo ${MAX_ANNI} anni` : `Almeno ${MIN_ANNI} anni`); return; }
    _anni = nuovi; rerender();
  }));
  body.querySelectorAll('[data-tutte]').forEach(el => el.addEventListener('click', () => { _tutte.add(el.dataset.tutte); rerender(); }));
  body.querySelectorAll('[data-cf]').forEach(el => el.addEventListener('click', () => _dettaglio(...el.dataset.cf.split('|'))));

  const graf = body.querySelector('#cf-mesi');
  if (graf) {
    const mesi = mesiConfronto(_periodi(), _tipo);
    const scegli = (i) => {
      graf.querySelectorAll('.escol').forEach((c, j) => c.classList.toggle('sel', j === i));
      const m = mesi[i];
      graf.querySelector('.ebar-detail').innerHTML = dettaglioGraficoHTML(nomeMese(m.mese), _segno(m.tot[1] - m.tot[0]), [
        { nome: _anni[0], valore: fmtEUR0(m.tot[0]), colore: 'var(--txt-3)' }, { nome: _anni[1], valore: fmtEUR0(m.tot[1]), colore: 'var(--accent)' }]);
    };
    graf.querySelectorAll('[data-cf-mese]').forEach(el => el.addEventListener('click', () => scegli(Number(el.dataset.cfMese))));
    scegli(mesi.length - 1);
  }
};

// Una categoria in ogni periodo: numeri, sottocategorie, movimenti dal periodo piu' recente
const _dettaglio = (macro, cat) => {
  const periodi = _periodi(), nomi = _nomi(periodi);
  const d = dettaglioConfronto(periodi, _tipo, macro, cat);
  const c = confrontoAbitudini(periodi, _tipo).categorie.find(x => x.macro === macro && x.cat === cat);
  const bene = _tipo === 'entrata';
  const volte = _ultimo(c.n) - c.n[0];
  const blocco = (nome, movs) => `
    <div class="section-lbl u-p-8-0"><span>${escapeHtml(nome)}</span><span class="num">${movs.length}</span></div>
    ${movs.length ? movs.map(rigaMovimentoHTML).join('') : '<div class="meta u-p-8-0">Nessun movimento</div>'}`;
  apriSheet(cat || macro, `
    ${_testa(nomi)}
    ${_rigaE('Totale', c.tot, bene)}
    ${_rigaT('Volte', c.n, { fmt: fmtNum, diff: `<b>${volte > 0 ? '+' : volte < 0 ? '−' : ''}${Math.abs(volte)}</b>` })}
    ${_rigaE('In media', c.media, bene)}
    ${d.sub.length > 1 ? `<div class="section-lbl u-p-8-0"><span>Sottocategorie</span></div>${d.sub.map(x => _rigaE(x.nome || 'Senza', x.tot, bene)).join('')}` : ''}
    ${nomi.map((n, i) => blocco(n, d.mov[i])).reverse().join('')}`, (sheet) => {
    sheet.querySelectorAll('[data-mov]').forEach(el => el.addEventListener('click', () => navigate('modifica', { id: el.dataset.mov })));
  });
};

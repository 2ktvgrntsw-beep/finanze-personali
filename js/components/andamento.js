// andamento.js — La card "Andamento" di Analisi e la pagina di dettaglio di ogni voce.
// Solo disegno: i numeri vengono tutti da kpiService.

import { escapeHtml, fmtEUR0, nomeMese } from '../core/utils.js';
import { navigate } from '../core/router.js';
import { andamentoAnno, storicoKpi, kpiAnno, vocePer, unaTantumAnno } from '../services/kpiService.js';
import { todayISO } from '../core/utils.js';

// ─── formati ────────────────────────────────────────────────────────────────
const _uno = (n) => (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');
export const fmtKpi = (v, unita, dettaglio = false) => {
  if (v == null) return '—';
  if (unita === '%') return (dettaglio ? _uno(v) : Math.round(v)) + '%';
  return _uno(v);
};
const _colStato = { ok: 'var(--up)', quasi: 'var(--warn)', no: 'var(--down)' };
const _colTend = { meglio: 'var(--up)', peggio: 'var(--down)', uguale: 'var(--txt-2)' };
const _freccia = (k) => (k.tendenza === 'uguale' ? '=' : k.valore > k.prec ? '▲' : '▼');
const _giornoMese = (iso) => `${parseInt(iso.slice(8, 10), 10)} ${nomeMese(parseInt(iso.slice(5, 7), 10) - 1).slice(0, 3).toLowerCase()}`;

// riga sotto l'etichetta: l'obiettivo, in una riga
const _sotto = (k) => {
  if (k.voce === 'risparmio') return `obiettivo ≥ ${k.obiettivo}%`;
  if (k.voce === 'desideri') return k.obiettivo != null ? `tetto ${Math.round(k.obiettivo)}%` : 'nessun tetto';
  if (k.voce === 'emergenza') return `obiettivo ${k.obiettivo} mesi`;
  return 'versato, non valore di mercato';
};

// barra verso l'obiettivo: la tacca è l'obiettivo, la scala arriva a 1,5 volte
const _barra = (k) => {
  if (k.obiettivo == null || k.valore == null) return '';
  const scala = k.obiettivo * 1.5;
  const w = Math.max(0, Math.min(100, k.valore / scala * 100));
  return `<div class="kpi-bar"><i style="width:${w}%;background:${_colStato[k.stato] || 'var(--accent)'}"></i><b style="left:${100 / 1.5}%"></b></div>`;
};

const _delta = (k) => (k.prec == null || k.tendenza == null ? ''
  : `<div class="kpi-delta" style="color:${_colTend[k.tendenza]}">${_freccia(k)} da ${fmtKpi(k.prec, k.unita)}</div>`);

// ─── la card in Analisi ─────────────────────────────────────────────────────
// riga "Una tantum": le segnate escono dai conti della card, devono restare a vista
const _rigaUnaTantum = (anno, oggi) => {
  const u = unaTantumAnno(anno, oggi);
  const n = u.movimenti.length;
  return `<div class="kpi-ut" data-una-tantum="${anno}" role="button">
    <span>Una tantum ${anno}</span>
    <span class="meta">${n} segnat${n === 1 ? 'a' : 'e'} ›</span></div>`;
};

export const andamentoCardHTML = (oggi = todayISO()) => {
  const a = andamentoAnno(oggi);
  return `
    <div class="card kpi-card">
      <div class="kpi-head"><b>Andamento ${a.anno}</b><span class="meta">al ${_giornoMese(a.al)} · vs ${Number(a.anno) - 1}</span></div>
      ${a.voci.map(k => `
        <div class="kpi-row" data-kpi="${k.voce}" role="button">
          <div><div class="kpi-lbl">${escapeHtml(k.etichetta)}</div><div class="meta">${_sotto(k)}</div></div>
          <div class="kpi-dx">
            <div class="kpi-val num" style="color:${_colStato[k.stato] || 'var(--txt)'}">${fmtKpi(k.valore, k.unita)}</div>
            ${_delta(k)}
          </div>
          ${_barra(k)}
        </div>`).join('')}
      ${_rigaUnaTantum(a.anno, oggi)}
    </div>`;
};

export const bindAndamento = (el) => {
  el.querySelectorAll('[data-una-tantum]').forEach(r => r.addEventListener('click', () =>
    navigate('una-tantum', { anno: r.dataset.unaTantum })));
  el.querySelectorAll('[data-kpi]').forEach(r => r.addEventListener('click', () => navigate('andamento', { voce: r.dataset.kpi })));
};

// ─── pagina di dettaglio ────────────────────────────────────────────────────
// una riga sola di spiegazione: come si calcola
const FORMULA = {
  risparmio: 'entrate − spese − capitale mutuo, no una tantum',
  desideri: 'desideri / entrate, no una tantum',
  emergenza: 'liquidità + investimenti (no fondo) / mese tipico',
  investito: 'versato (no fondo) / 12 mesi tipici',
};
// le colonne della tabella per anno: [intestazione, valore]
const COLONNE = {
  risparmio: [['Entrate', k => fmtEUR0(k.entrate)], ['Libero', k => fmtEUR0(k.libero)]],
  desideri: [['Desideri', k => fmtEUR0(k.desideri)], ['Entrate', k => fmtEUR0(k.entrate)]],
  emergenza: [['Disponibile', k => (k.valore == null ? '—' : (k.stima ? '≈' : '') + fmtEUR0(k.disponibile))], ['Mese tipico', k => fmtEUR0(k.tipica)]],
  investito: [['Versato', k => fmtEUR0(k.versato)], ['Anno tipico', k => fmtEUR0(k.spesaAnnua)]],
};
// dove approfondire (le pagine che prima si aprivano dalle card di sintesi)
const LINK = {
  risparmio: ['bilancio', 'Bilancio anno per anno'],
  desideri: ['bisogni', 'Bisogni e desideri · tetto'],
  emergenza: ['patrimonio', 'Patrimonio'],
  investito: ['investimenti', 'Investimenti'],
};

const _etichettaAnno = (k) => (k.periodo.parziale ? `${k.anno} · al ${_giornoMese(k.periodo.a)}`
  : k.incompleto ? `${k.anno} · da ${nomeMese(parseInt(k.incompleto.slice(5, 7), 10) - 1).slice(0, 3).toLowerCase()}` : k.anno);

// Colonne per anno, dal più vecchio: una sola serie, un colore; la linea è l'obiettivo.
const _grafico = (righe, def) => {
  const dati = righe.slice().reverse().filter(k => k.valore != null);
  if (dati.length < 2) return '';
  const obiettivo = righe[0].obiettivo;
  const W = 340, H = 150, top = 14, bottom = 22, left = 4;
  const vals = dati.map(k => k.valore);
  const max = Math.max(...vals, obiettivo || 0) * 1.1 || 1;
  const min = Math.min(0, ...vals);
  const y = (v) => top + (max - v) / (max - min) * (H - top - bottom);
  const passo = (W - left) / dati.length;
  const larg = Math.max(4, Math.min(22, passo - 4));
  const barre = dati.map((k, i) => {
    const x = left + i * passo + (passo - larg) / 2;
    const y0 = y(0), y1 = y(k.valore);
    const h = Math.max(1, Math.abs(y0 - y1));
    const ultimo = i === dati.length - 1;
    return `<g><title>${k.anno}: ${fmtKpi(k.valore, def.unita, true)}${def.unita !== '%' ? ' ' + def.unita : ''}</title>
      <rect x="${x}" y="${Math.min(y0, y1)}" width="${larg}" height="${h}" rx="4" fill="${ultimo ? 'var(--accent)' : 'var(--accent-deep)'}" opacity="${ultimo ? 1 : 0.55}"/>
      ${ultimo || i === 0 || i % 2 === dati.length % 2 ? `<text x="${x + larg / 2}" y="${H - 6}" text-anchor="middle" class="kpi-ax">'${String(k.anno).slice(2)}</text>` : ''}
      ${ultimo ? `<text x="${x + larg / 2}" y="${Math.min(y0, y1) - 4}" text-anchor="middle" class="kpi-lab">${fmtKpi(k.valore, def.unita)}</text>` : ''}</g>`;
  }).join('');
  const linea = obiettivo != null && obiettivo <= max
    ? `<line x1="${left}" x2="${W}" y1="${y(obiettivo)}" y2="${y(obiettivo)}" class="kpi-obj"/><text x="${left}" y="${y(obiettivo) - 4}" class="kpi-ax">${def.voce === 'desideri' ? 'tetto' : 'obiettivo'}</text>` : '';
  return `<svg class="kpi-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(def.etichetta)} per anno">
    <line x1="${left}" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="kpi-base"/>${barre}${linea}</svg>`;
};

export const renderAndamento = (root, params = {}) => {
  const def = vocePer(params.voce) || vocePer('risparmio');
  document.getElementById('view-title').textContent = def.etichetta;
  const oggi = todayISO();
  const righe = storicoKpi(def.voce, oggi);
  const k = righe[0] || kpiAnno(def.voce, oggi.slice(0, 4), oggi);
  const col = COLONNE[def.voce];
  const [rotta, testoLink] = LINK[def.voce];

  root.innerHTML = `
    <div class="card kpi-hero">
      <div class="meta">${k.anno} · al ${_giornoMese(k.periodo.a)}</div>
      <div class="kpi-big num" style="color:${_colStato[k.stato] || 'var(--txt)'}">${fmtKpi(k.valore, def.unita, true)}${def.unita !== '%' ? ` <span class="kpi-unita">${def.unita}</span>` : ''}</div>
      ${k.prec != null ? `<div class="kpi-delta" style="color:${_colTend[k.tendenza]}">${_freccia(k)} da ${fmtKpi(k.prec, def.unita, true)} · stesso periodo ${k.confronto.anno}</div>` : ''}
      <div class="meta" style="margin-top:6px">${_sotto(k)}</div>
      <div class="meta kpi-formula">${FORMULA[def.voce]}</div>
    </div>
    <div class="card">
      ${_grafico(righe, def)}
      <table class="kpi-tab">
        <tr><th>Anno</th>${col.map(([t]) => `<th>${t}</th>`).join('')}<th>${def.unita === '%' ? '%' : def.unita}</th></tr>
        ${righe.map(r => `<tr>
          <td>${_etichettaAnno(r)}</td>${col.map(([, f]) => `<td class="num">${f(r)}</td>`).join('')}
          <td class="num" style="color:${_colStato[r.stato] || 'var(--txt)'}">${fmtKpi(r.valore, def.unita, true)}</td></tr>`).join('')}
      </table>
      ${def.voce === 'emergenza' ? '<div class="meta" style="margin-top:8px">≈ stima dai movimenti</div>' : ''}
    </div>
    ${def.voce === 'risparmio' || def.voce === 'desideri' ? `<div class="card">${_rigaUnaTantum(k.anno, oggi)}</div>` : ''}
    <button class="btn btn-ghost" id="kpi-link" style="width:100%">${testoLink} ›</button>`;

  root.querySelector('#kpi-link').addEventListener('click', () => navigate(rotta));
  bindAndamento(root);
};

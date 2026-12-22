// andamento.js — La card "Andamento" di Analisi e la pagina di dettaglio di ogni voce.
// Solo disegno: i numeri vengono tutti da kpiService.

import { escapeHtml, fmtEUR0, fmtNum, nomeMese, fmtGiornoMese, toast, todayISO, tacche, fmtTacca } from '../core/utils.js';
import { navigate } from '../core/router.js';
import { andamentoAnno, storicoKpi, kpiAnno, vocePer, unaTantumAnno, mattoniKpi, quotaObiettivo, obiettivoDi, obiettivoPredefinito, impostaObiettivo } from '../services/kpiService.js';
import { apriSheet } from './shared.js';
import { UI_SVG } from '../core/icons.js';

// ─── formati ────────────────────────────────────────────────────────────────
const _uno = (n) => fmtNum(Math.round(n * 10) / 10, 1);
export const fmtKpi = (v, unita, dettaglio = false) => {
  if (v == null) return '—';
  if (unita === '%') return (dettaglio ? _uno(v) : fmtNum(Math.round(v))) + '%';
  return _uno(v);
};
const _colStato = { ok: 'var(--up)', quasi: 'var(--warn)', no: 'var(--down)' };
const _colTend = { meglio: 'var(--up)', peggio: 'var(--down)', uguale: 'var(--txt-2)' };
const _freccia = (k) => (k.tendenza === 'uguale' ? '=' : k.valore > k.prec ? '▲' : '▼');
const _giornoMese = fmtGiornoMese;

const _num = (v) => String(v).replace('.', ',');
// riga sotto l'etichetta: l'obiettivo, in una riga
const _sotto = (k) => {
  if (k.voce === 'risparmio') return `obiettivo ≥ ${_num(k.obiettivo)}%`;
  if (k.voce === 'desideri') return k.obiettivo != null ? `tetto ${Math.round(k.obiettivo)}%` : 'nessun tetto';
  if (k.voce === 'emergenza') return `obiettivo ${_num(k.obiettivo)} mesi`;
  return k.obiettivo != null ? `obiettivo ${_num(k.obiettivo)} anni` : 'versato, non valore di mercato';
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
// anello verso l'obiettivo (o, per i desideri, quanto del tetto è usato)
const _anello = (k) => {
  const q = quotaObiettivo(k);
  if (q == null) return '';
  const r = 30, c = 2 * Math.PI * r;
  const testo = k.voce === 'desideri' ? 'del tetto' : 'obiettivo';
  return `<div class="kpi-anello">
    <svg viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="${r}" class="kpi-anello-fondo"/>
      <circle cx="36" cy="36" r="${r}" class="kpi-anello-pieno" stroke="${_colStato[k.stato] || 'var(--accent)'}"
        stroke-dasharray="${(q * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 36 36)"/></svg>
    <div class="kpi-anello-t"><b class="num">${Math.round(k.valore / k.obiettivo * 100)}%</b><span>${testo}</span></div>
  </div>`;
};
const _mattoni = (k) => {
  const m = mattoniKpi(k);
  return m.length ? `<div class="kpi-mattoni">${m.map(x => `
    <div class="kpi-mattone ${x.stato || ''}"><span>${escapeHtml(x.lbl)}</span><b class="num">${x.segno || ''}${fmtEUR0(x.val)}</b></div>`).join('')}</div>` : '';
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
  const W = 320, H = 154, top = 18, bottom = 22, left = 28;
  const vals = dati.map(k => k.valore);
  const max = Math.max(...vals, obiettivo || 0) * 1.1 || 1;
  const min = Math.min(0, ...vals);
  const y = (v) => top + (max - v) / (max - min) * (H - top - bottom);
  const passo = (W - left) / dati.length;
  const larg = Math.max(4, Math.min(22, passo - 4));
  const testi = dati.map(k => fmtKpi(k.valore, def.unita));
  const tuttiValori = Math.max(...testi.map(t => t.length)) * 6.4 <= passo;
  const barre = dati.map((k, i) => {
    const x = left + i * passo + (passo - larg) / 2;
    const y0 = y(0), y1 = y(k.valore);
    const h = Math.max(1, Math.abs(y0 - y1));
    const ultimo = i === dati.length - 1;
    return `<g><title>${k.anno}: ${fmtKpi(k.valore, def.unita, true)}${def.unita !== '%' ? ' ' + def.unita : ''}</title>
      <rect x="${x}" y="${Math.min(y0, y1)}" width="${larg}" height="${h}" rx="4" fill="${ultimo ? 'var(--accent)' : 'var(--accent-deep)'}" opacity="${ultimo ? 1 : 0.55}"/>
      <text x="${x + larg / 2}" y="${H - 6}" text-anchor="middle" class="kpi-ax">'${String(k.anno).slice(2)}</text>
      ${ultimo || tuttiValori ? `<text x="${x + larg / 2}" y="${Math.min(y0, y1) - 5}" text-anchor="middle" class="${ultimo ? 'kpi-lab' : 'kpi-ax'}">${testi[i]}</text>` : ''}</g>`;
  }).join('');
  const rif = tacche(min, max);
  const griglia = rif.valori.map(v => (v === 0 ? '' : `<line x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="kpi-base"/>`)
    + `<text x="${left - 6}" y="${y(v) + 4}" text-anchor="end" class="kpi-ax">${fmtTacca(v, rif.passo)}</text>`).join('');
  const linea = obiettivo != null && obiettivo <= max
    ? `<line x1="${left}" x2="${W}" y1="${y(obiettivo)}" y2="${y(obiettivo)}" class="kpi-obj"/>` : '';
  const legenda = linea ? `<div class="elegend"><span><i class="tratto"></i>${def.voce === 'desideri' ? 'tetto' : 'obiettivo'} ${_num(obiettivo)}${def.unita === '%' ? '%' : ` ${def.unita}`}</span></div>` : '';
  return `${legenda}<svg class="kpi-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(def.etichetta)} per anno">
    ${griglia}<line x1="${left}" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="kpi-base"/>${linea}${barre}</svg>`;
};

// Sheet per cambiare l'obiettivo della voce (per i desideri: il tetto, lo stesso di Bisogni)
const UNITA_OBIETTIVO = { risparmio: '% delle entrate', desideri: '% delle entrate', emergenza: 'mesi', investito: 'anni di spesa' };
export const apriObiettivo = (def, dopo) => {
  const attuale = obiettivoDi(def.voce), pred = obiettivoPredefinito(def.voce);
  const nome = def.voce === 'desideri' ? 'Tetto' : 'Obiettivo';
  const togli = pred != null ? (attuale !== pred ? `Ripristina ${_num(pred)}` : '') : (attuale != null ? 'Rimuovi' : '');
  apriSheet(`${nome} · ${def.etichetta}`, `
    <label class="meta" for="ob-val">${nome} (${UNITA_OBIETTIVO[def.voce]})</label>
    <input type="text" inputmode="decimal" id="ob-val" class="sheet-input" value="${attuale != null ? _num(attuale) : ''}">
    <div class="btn-row">
      ${togli ? `<button class="btn btn-secondary" id="ob-togli">${togli}</button>` : ''}
      <button class="btn btn-primary" id="ob-ok">Salva</button>
    </div>`, (body, chiudi) => {
    body.querySelector('#ob-ok').addEventListener('click', async () => {
      const v = parseFloat(String(body.querySelector('#ob-val').value).replace(',', '.'));
      try { await impostaObiettivo(def.voce, v); } catch (e) { toast(e.message); return; }
      chiudi(); toast(`${nome} salvato`); dopo();
    });
    const t = body.querySelector('#ob-togli');
    if (t) t.addEventListener('click', async () => { await impostaObiettivo(def.voce, null); chiudi(); dopo(); });
  });
};

export const renderAndamento = (root, params = {}) => {
  const def = vocePer(params.voce) || vocePer('risparmio');
  document.getElementById('view-title').textContent = def.titolo || def.etichetta;
  const oggi = todayISO();
  const righe = storicoKpi(def.voce, oggi);
  const k = righe[0] || kpiAnno(def.voce, oggi.slice(0, 4), oggi);
  const col = COLONNE[def.voce];
  const [rotta, testoLink] = LINK[def.voce];

  root.innerHTML = `
    <div class="card kpi-hero">
      <div class="kpi-hero-top">
        <div class="kpi-hero-sx">
          <div class="meta">${k.anno} · al ${_giornoMese(k.periodo.a)}</div>
          <div class="kpi-big num" style="color:${_colStato[k.stato] || 'var(--txt)'}">${fmtKpi(k.valore, def.unita, true)}${def.unita !== '%' ? ` <span class="kpi-unita">${def.unita}</span>` : ''}</div>
          ${k.prec != null ? `<div class="kpi-delta" style="color:${_colTend[k.tendenza]}">${_freccia(k)} da ${fmtKpi(k.prec, def.unita, true)} nel ${k.confronto.anno}</div>` : ''}
          <button class="kpi-obiettivo" id="kpi-obiettivo">${k.obiettivo == null ? (def.voce === 'desideri' ? 'Imposta un tetto' : 'Imposta un obiettivo') : _sotto(k)} ${UI_SVG.matita}</button>
        </div>
        ${_anello(k)}
      </div>
      ${_mattoni(k)}
      ${def.voce === 'investito' && k.conFondo != null ? `<div class="fx-riga kpi-confondo"><span class="n">Con il fondo pensione</span><span class="v num">${fmtKpi(k.conFondo, def.unita, true)} ${def.unita}</span></div>` : ''}
    </div>
    <div class="card">
      ${_grafico(righe, def)}
      <table class="kpi-tab">
        <tr><th>Anno</th>${col.map(([t]) => `<th>${t}</th>`).join('')}<th>${def.unita === '%' ? '%' : def.unita}</th></tr>
        ${righe.map(r => `<tr>
          <td>${_etichettaAnno(r)}</td>${col.map(([, f]) => `<td class="num">${f(r)}</td>`).join('')}
          <td class="num" style="color:${_colStato[r.stato] || 'var(--txt)'}">${fmtKpi(r.valore, def.unita, true)}</td></tr>`).join('')}
      </table>
      ${def.voce === 'emergenza' ? '<div class="meta u-mt-8">≈ stima dai movimenti</div>' : ''}
    </div>
    ${def.voce === 'risparmio' || def.voce === 'desideri' ? `<div class="card">${_rigaUnaTantum(k.anno, oggi)}</div>` : ''}
    <button class="btn btn-ghost u-w-100pc" id="kpi-link">${testoLink} ›</button>`;

  root.querySelector('#kpi-link').addEventListener('click', () => navigate(rotta));
  root.querySelector('#kpi-obiettivo').addEventListener('click', () => apriObiettivo(def, () => renderAndamento(root, params)));
  bindAndamento(root);
};

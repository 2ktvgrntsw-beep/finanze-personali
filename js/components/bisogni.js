// bisogni.js — Bisogni e desideri (pagina a sé, ci si arriva dalla card in Analisi).
//
// Ordine della pagina (scelto dall'utente, 3.40):
//  1. bisogni/desideri del periodo, col grafico per mese nella stessa card (tocca un
//     mese: il dettaglio sta sotto, come in ogni grafico);
//  2. il tetto: desideri in % delle ENTRATE (al netto delle una tantum), col grafico
//     degli anni e la linea del tetto nella stessa card;
//  3. elenco dei bisogni e "da classificare";
//  4. in fondo "Dove tagliare": i desideri per voce, col confronto col periodo prima.
// La rata del mutuo qui conta INTERA (è la spesa che esce dal conto); nel Bilancio
// invece la quota capitale è risparmio e sta a parte. Scelta voluta, detta in pagina.
//
//   #/bisogni            ultimi 12 mesi completi
//   #/bisogni?anno=2025  un anno (l'anno in corso: da gennaio a oggi)

import { state } from '../core/store.js';
import { fmtEUR0, escapeHtml, nomeMese, toast, todayISO } from '../core/utils.js';
import { navigate } from '../core/router.js';
import { dettaglioGraficoHTML } from '../core/sparkline.js';
import { apriSheet, colonneAnniHTML } from './shared.js';
import { _barreImpilate } from './energia.js';
import { apriObiettivo } from './andamento.js';
import { vocePer } from '../services/kpiService.js';
import {
  aggregaNatura, daClassificare, impostaNaturaCategoria, SEP, vociTra, tettoDesideri,
} from '../services/naturaService.js';
import { eAnnoFuturo } from '../services/movimentiService.js';
import { bilancioAnnuale, quotaDesideriSuEntrate } from '../services/bilancioService.js';

const NATURE = [{ k: 'B', nome: 'Bisogni', colore: 'var(--bisogni)' }, { k: 'D', nome: 'Desideri', colore: 'var(--desideri)' }, { k: 'N', nome: 'Da classificare', colore: 'var(--txt-3)' }];
export const COL_NATURA = { B: 'var(--bisogni)', D: 'var(--desideri)', N: 'var(--txt-3)' };

let _periodo = '12m';     // '12m' | 'AAAA'
let _annoQ = null;        // anno scelto nel grafico dei desideri negli anni
const _aperte = { D: false, B: false };

const _pad = (n) => String(n).padStart(2, '0');
const _ultimoGiorno = (y, m) => new Date(y, m, 0).getDate();

// Il periodo scelto e quello con cui confrontarlo (stessa durata, un anno prima)
const _periodi = () => {
  const oggi = new Date();
  if (_periodo === '12m') {
    let y = oggi.getFullYear(), m = oggi.getMonth();   // mese precedente (1-12)
    if (m === 0) { m = 12; y--; }
    const mesi = [];
    let yy = y, mm = m;
    for (let i = 0; i < 12; i++) { mesi.unshift(`${yy}-${_pad(mm)}`); mm--; if (mm === 0) { mm = 12; yy--; } }
    const da = `${mesi[0]}-01`, a = `${y}-${_pad(m)}-${_ultimoGiorno(y, m)}`;
    const daP = `${Number(da.slice(0, 4)) - 1}${da.slice(4)}`, aP = `${y - 1}-${_pad(m)}-${_ultimoGiorno(y - 1, m)}`;
    return { mesi, da, a, daP, aP, nMesi: 12, etichetta: `${_lblMese(mesi[0])} – ${_lblMese(mesi[11])}`, etichettaPrima: '12 mesi prima' };
  }
  const y = Number(_periodo);
  const corrente = y === oggi.getFullYear();
  const meseFine = corrente ? oggi.getMonth() + 1 : 12;
  const mesi = Array.from({ length: meseFine }, (_, i) => `${y}-${_pad(i + 1)}`);
  const a = corrente ? todayISO() : `${y}-12-31`;
  const aP = corrente ? `${y - 1}${a.slice(4)}` : `${y - 1}-12-31`;
  return {
    mesi, da: `${y}-01-01`, a, daP: `${y - 1}-01-01`, aP, nMesi: meseFine,
    etichetta: corrente ? `${y} · da gennaio a oggi` : String(y),
    etichettaPrima: corrente ? `gen–${nomeMese(meseFine - 1).slice(0, 3).toLowerCase()} ${y - 1}` : String(y - 1),
  };
};
const _lblMese = (am) => { const [y, m] = am.split('-'); return `${nomeMese(+m - 1).slice(0, 3)} ${y.slice(2)}`; };
const _anni = () => [...new Set(state.movimenti.filter(m => m.tipo === 'spesa' && !eAnnoFuturo(m.data.slice(0, 4))).map(m => m.data.slice(0, 4)))].sort().reverse();

export const renderBisogni = async (root, params = {}) => {
  document.getElementById('view-title').textContent = 'Bisogni e desideri';
  if (params.anno) { _periodo = String(params.anno); }
  _disegna(root);
};

const _disegna = (root) => {
  const P = _periodi();
  const agg = aggregaNatura(P.mesi, P.a);
  const ora = vociTra(P.da, P.a), prima = vociTra(P.daP, P.aP);
  const tetto = tettoDesideri();
  const quota = quotaDesideriSuEntrate(P.da, P.a);

  const { B, D, N } = ora;
  const T = B + D + N;
  const pct = (x) => T ? Math.round(x / T * 100) : 0;

  // liste "dove tagliare": voce, totale, €/mese, scarto col periodo prima
  const primaPer = new Map(prima.voci.map(v => [v.chiave, v.imp]));
  const lista = (nat) => {
    const voci = ora.voci.filter(v => v.nat === nat).sort((a, b) => b.imp - a.imp);
    // anche le voci sparite (c'erano prima, ora zero): sono un taglio riuscito
    for (const v of prima.voci) if (v.nat === nat && !ora.voci.some(x => x.chiave === v.chiave)) voci.push({ ...v, imp: 0 });
    return voci;
  };
  const rigaVoce = (v) => {
    const p = primaPer.get(v.chiave) || 0;
    const delta = Math.round(v.imp - p);
    const colDelta = delta > 0 ? 'var(--down)' : delta < 0 ? 'var(--up)' : 'var(--txt-3)';
    return `<div class="conto-riga" data-voce="${escapeHtml(v.chiave)}">
      <div class="conto-nome">${escapeHtml(v.etichetta)}<div class="meta u-fs-11_5 u-mt-2">${escapeHtml(v.macro)} · ${fmtEUR0(v.imp / P.nMesi)}/mese</div></div>
      <div class="conto-saldo num u-ta-right">${fmtEUR0(v.imp)}<div class="num" style="font-size:11.5px;font-weight:600;color:${colDelta}">${delta > 0 ? '+' : delta < 0 ? '−' : ''}${delta ? fmtEUR0(Math.abs(delta)) : '='}</div></div>
    </div>`;
  };
  const blocco = (nat, titolo) => {
    const voci = lista(nat);
    if (!voci.length) return '';
    const mostra = _aperte[nat] ? voci : voci.slice(0, 5);
    return `
      <div class="section-lbl"><span>${titolo}</span><span>vs ${escapeHtml(P.etichettaPrima)}</span></div>
      <div class="card u-p-4-14">
        ${mostra.map(rigaVoce).join('')}
        ${voci.length > 5 ? `<div class="conto-riga" data-apri="${nat}"><div class="conto-nome u-c-accent">${_aperte[nat] ? 'Mostra meno' : `Mostra tutte le voci (${voci.length})`}</div></div>` : ''}
      </div>`;
  };

  // quota desideri sulle entrate, anno per anno
  const anni = bilancioAnnuale().filter(r => r.entrateOrdinarie > 0).sort((a, b) => a.anno.localeCompare(b.anno));
  const quote = anni.map(r => ({ anno: r.anno, valore: r.desideri / r.entrateOrdinarie * 100, desideri: r.desideri, entrate: r.entrateOrdinarie }));
  if (!quote.some(q => q.anno === _annoQ)) _annoQ = quote.at(-1)?.anno;
  const qSel = quote.find(q => q.anno === _annoQ);

  // card tetto
  const pq = quota.pct;
  const sopra = tetto != null && pq != null && pq > tetto;
  const scala = Math.max(pq || 0, tetto || 0, 10) * 1.25;
  const cardTetto = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:baseline">
        <span class="meta">Desideri sulle entrate · ${escapeHtml(P.etichetta)}</span>
        <span class="act u-c-accent u-fs-12 u-cur-pointer" id="tetto-mod">${tetto ? 'Modifica tetto' : 'Imposta tetto'}</span>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:6px">
        <span class="num" style="font-size:21px;font-weight:700;color:${sopra ? 'var(--down)' : 'var(--txt)'}">${pq == null ? '—' : Math.round(pq) + '%'}</span>
        <span class="meta">${tetto ? `tetto ${Math.round(tetto)}%` : 'nessun tetto impostato'}</span>
      </div>
      <div style="position:relative;height:8px;border-radius:4px;background:var(--surface-3);margin:8px 0 6px;overflow:hidden">
        <div style="width:${pq ? Math.min(100, pq / scala * 100) : 0}%;height:100%;background:var(--desideri)"></div>
        ${tetto ? `<div style="position:absolute;top:0;bottom:0;left:${tetto / scala * 100}%;width:2px;background:var(--txt)"></div>` : ''}
      </div>
      <div class="meta">${fmtEUR0(quota.desideri)} di desideri su ${fmtEUR0(quota.entrate)} di entrate${tetto ? (sopra ? ` · <span class="u-c-down">${fmtEUR0(quota.desideri - quota.entrate * tetto / 100)} sopra il tetto</span>` : ` · margine ${fmtEUR0(quota.entrate * tetto / 100 - quota.desideri)}`) : ''}</div>
      <div class="meta ng-tit"><span>Desideri negli anni · % delle entrate</span></div>
      ${colonneAnniHTML(quote, { testo: (v) => Math.round(v) + '%', etichetta: 'Desideri sulle entrate per anno', sel: _annoQ, tocco: true,
    obiettivo: tetto || null, nomeObiettivo: `tetto ${Math.round(tetto)}%` })}
      ${qSel ? `<div class="ebar-detail">${dettaglioGraficoHTML(qSel.anno, Math.round(qSel.valore) + '%', [
    { nome: 'Desideri', valore: fmtEUR0(qSel.desideri) }, { nome: 'Entrate', valore: fmtEUR0(qSel.entrate) }])}</div>` : ''}
    </div>`;

  const daClass = daClassificare();
  root.innerHTML = `
    <div class="chip-row" style="margin:12px 0 10px">
      <div class="chip ${_periodo === '12m' ? 'on' : ''}" data-periodo="12m">Ultimi 12 mesi</div>
      ${_anni().map(a => `<div class="chip ${_periodo === a ? 'on' : ''}" data-periodo="${a}">${a}</div>`).join('')}
    </div>

    <div class="card">
      <div class="meta">${escapeHtml(P.etichetta)} · spese ${fmtEUR0(T)}</div>
      <div style="display:flex;height:10px;border-radius:5px;overflow:hidden;margin:12px 0 10px;background:var(--surface-2)">
        <div style="width:${T ? B / T * 100 : 0}%;background:var(--bisogni)"></div>
        <div style="width:${T ? D / T * 100 : 0}%;background:var(--desideri)"></div>
        <div style="flex:1;background:${N ? 'var(--txt-3)' : 'transparent'}"></div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
        <div><div class="meta"><span class="nat-dot" style="background:var(--bisogni)"></span>Bisogni</div>
          <div class="num" style="font-size:18px;font-weight:700">${fmtEUR0(B)}</div>
          <div class="meta">${pct(B)}% · ${fmtEUR0(B / P.nMesi)}/mese</div></div>
        <div><div class="meta"><span class="nat-dot" style="background:var(--desideri)"></span>Desideri</div>
          <div class="num" style="font-size:18px;font-weight:700">${fmtEUR0(D)}</div>
          <div class="meta">${pct(D)}% · ${fmtEUR0(D / P.nMesi)}/mese</div></div>
      </div>
      ${N ? `<div class="meta u-mt-10">Da classificare: <b class="num">${fmtEUR0(N)}</b></div>` : ''}
      <div class="meta u-mt-16">Per mese</div>
      <div id="bis-mesi" class="u-mt-10"></div>
    </div>

    ${cardTetto}

    ${blocco('B', 'Bisogni')}

    ${daClass.length ? `
      <div class="section-lbl"><span>Da classificare</span></div>
      <div class="card u-p-4-14">
        ${daClass.map(c => `<div class="conto-riga" data-classifica="${escapeHtml(c.macro)}${SEP}${escapeHtml(c.cat)}"><div class="conto-nome">${escapeHtml(c.cat)}<div class="meta u-fs-11_5 u-mt-2">${escapeHtml(c.macro)}</div></div><div class="conto-saldo num">${fmtEUR0(c.imp)}</div><div class="conto-chev">›</div></div>`).join('')}
      </div>` : ''}

    ${blocco('D', 'Dove tagliare')}

    <p class="meta u-m-10-4">Rata del mutuo intera.</p>
    <button class="btn btn-secondary" id="vai-categorie">Cambia le etichette in Categorie</button>
  `;

  const r = () => _disegna(root);
  root.querySelectorAll('[data-periodo]').forEach(el => el.addEventListener('click', () => { _periodo = el.dataset.periodo; r(); }));
  root.querySelectorAll('[data-anno]').forEach(el => el.addEventListener('click', () => { _annoQ = el.dataset.anno; r(); }));
  _barreImpilate(root.querySelector('#bis-mesi'), P.mesi.map((am, i) => ({
    label: nomeMese(+am.slice(5) - 1).slice(0, 3), titolo: `${nomeMese(+am.slice(5) - 1)} ${am.slice(0, 4)}`,
    valori: { B: agg.B[i], D: agg.D[i], N: agg.N[i] }, tot: agg.B[i] + agg.D[i] + agg.N[i],
  })), NATURE, fmtEUR0);
  root.querySelectorAll('[data-apri]').forEach(el => el.addEventListener('click', () => { _aperte[el.dataset.apri] = !_aperte[el.dataset.apri]; r(); }));
  root.querySelectorAll('[data-voce]').forEach(el => el.addEventListener('click', () => {
    const [macro, cat, sub] = el.dataset.voce.split(SEP);
    navigate('movimenti', { macro, cat, sub: sub || undefined, da: P.da, a: P.a });
  }));
  root.querySelectorAll('[data-classifica]').forEach(el => el.addEventListener('click', () => {
    const [macro, cat] = el.dataset.classifica.split(SEP);
    scegliNatura(cat, async (v) => { await impostaNaturaCategoria(macro, cat, v); toast('Classificata'); r(); });
  }));
  root.querySelector('#tetto-mod').addEventListener('click', () => apriObiettivo(vocePer('desideri'), r));
  root.querySelector('#vai-categorie').addEventListener('click', () => navigate('categorie'));
};

// Sheet di scelta Bisogno / Desiderio (usato anche da Categorie)
export const scegliNatura = (titolo, onScelta) => {
  apriSheet(titolo, `
    <p class="meta u-mb-12">Vale per tutta la categoria</p>
    <div class="btn-row">
      <button class="btn btn-secondary" data-n="B" style="border-color:var(--bisogni)">Bisogno</button>
      <button class="btn btn-secondary" data-n="D" style="border-color:var(--desideri)">Desiderio</button>
    </div>
  `, (b, chiudi) => {
    b.querySelectorAll('[data-n]').forEach(x => x.addEventListener('click', async () => { chiudi(); await onScelta(x.dataset.n); }));
  });
};

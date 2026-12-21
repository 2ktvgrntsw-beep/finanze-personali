// fisco.js — Sezione Fisco: imposte pagate e dichiarazioni.
//
// Vive da sola (Altro → Sezioni) e non dentro Stipendi, dove stava prima insieme a
// buste e fondo pensione: quattro argomenti diversi nella stessa sezione erano troppi.
// I dati però restano gli stessi — buste in state.stipendi, 730 in state.fisco —
// quindi le due sezioni si aggiornano insieme senza doversi passare niente.
//
// Dalla 3.67 le due pagine hanno ruoli separati:
//  · FISCO: quanto hai pagato in tutto e la tabella anno per anno (una sola, per anno
//    d'imposta: trattenuto in busta, dovuto secondo il 730, rimborso);
//  · DICHIARAZIONI: un 730 alla volta, nell'ordine del modello (prospetto730).
// Una regola di lettura: la riga mostra l'anno e UN numero, il resto si apre al tocco.

import { fmtEUR, fmtEURint, escapeHtml, nomeMese, conta } from '../core/utils.js';
import { navigate } from '../core/router.js';
import {
  fiscoTotale, storicoFiscale, saldoDichiarazioni, rimborsoAtteso, VOCI_IMPOSTE, plafondFondo,
} from '../services/stipendiService.js';
import { attesoAnno, prospetto730, stima730, fondoEntroDicembre } from '../services/fiscoService.js';
import { dichiarazioni } from '../core/dichiarazioni.js';

// Riga d'anno che si apre al tocco: un solo numero visibile, il resto dentro.
const _riga = (chiave, anno, valore, corpo, aperta, nota) => `
  <div class="yrow ${aperta ? 'on' : ''}" data-y="${chiave}">
    <span class="anno num">${anno}</span>
    <span class="meta">${nota || ''}</span>
    <span class="val num">${valore}</span>
    <span class="ch">›</span>
  </div>
  <div class="ybody ${aperta ? 'on' : ''}" data-ybody="${chiave}">${corpo}</div>`;

const _r = (nome, val, forte) => `<div class="r"><span>${nome}</span>${forte ? `<b>${val}</b>` : `<span>${val}</span>`}</div>`;
const _pct = (v, tot) => { const p = tot ? v / tot * 100 : 0; return p > 0 && p < 1 ? '<1%' : Math.round(p) + '%'; };
const _quando = (a) => `${nomeMese(a.mese - 1).toLowerCase()} ${a.anno}`;

// Stato del rimborso di un 730, in poche parole: arrivato / in arrivo.
const _statoRimborso = (r) => {
  if (!r || !r.previsto) return '';
  if (r.inArrivo) return r.incassato ? `${fmtEURint(r.residuo)} in arrivo` : `in arrivo nel ${r.presentata}`;
  return r.arrivo ? `arrivato a ${_quando(r.arrivo)}` : '';
};

// Un gestore solo, in delega: apre/chiude le righe d'anno.
const _legaRighe = (root, aperti) => {
  root.addEventListener('click', (e) => {
    const vai = e.target.closest('[data-vai]');
    if (vai) { navigate('fisco-dichiarazioni', { anno: vai.dataset.vai }); return; }
    const h = e.target.closest('[data-y]');
    if (!h) return;
    const k = h.dataset.y;
    aperti[k] = !aperti[k];
    h.classList.toggle('on', aperti[k]);
    root.querySelector(`[data-ybody="${k}"]`)?.classList.toggle('on', aperti[k]);
  });
};

// ═══════════════════════════════════════════════════════════════════════════
// HOME FISCO — quanto hai pagato, e anno per anno quanto era dovuto e quanto è tornato.
// ═══════════════════════════════════════════════════════════════════════════
const _apertiFisco = {};

export const renderFisco = async (root) => {
  document.getElementById('view-title').textContent = 'Fisco';
  const t = fiscoTotale();
  const atteso = rimborsoAtteso();
  const voci = VOCI_IMPOSTE.map(v => ({ ...v, val: t[v.k] || 0 })).filter(v => v.val > 0);
  // il prossimo 730: l'anno piu' recente con buste e senza dichiarazione
  const annoStima = Math.max(0, ...storicoFiscale().filter(a => a.trattenuto != null && a.impostaDovuta == null).map(a => a.anno));
  const st = annoStima ? stima730(annoStima) : null;
  // fondo pensione: sempre visibile, l'ultimo anno con dati (unico ingresso alla Deduzione)
  const annoDed = plafondFondo().anni[0];
  const rigaDed = annoDed ? plafondFondo(annoDed).riga : null;
  const fondo = annoDed === new Date().getFullYear() ? fondoEntroDicembre(annoDed) : null;

  const righe = storicoFiscale().map(a => {
    const r = a.rimborso;
    const corpo = `
      ${a.voci ? VOCI_IMPOSTE.filter(v => a.voci[v.k]).map(v => _r(v.nome, fmtEUR(a.voci[v.k]))).join('') : ''}
      ${a.trattenuto != null ? _r('Trattenuto in busta', fmtEUR(a.trattenuto), true) : ''}
      ${a.impostaDovuta != null ? _r('IRPEF dovuta secondo il 730', fmtEURint(a.impostaDovuta), true) : ''}
      ${r && r.previsto ? _r(`Rimborso 730 · ${_statoRimborso(r)}`, '+' + fmtEURint(r.previsto), true) : ''}
      ${a.impostaDovuta != null ? `<div class="fx-vai" data-vai="${a.anno}">Dichiarazione ${a.anno} ›</div>` : ''}`;
    const nota = r && r.previsto
      ? `<span class="u-c-up">+${fmtEURint(r.previsto)}${r.inArrivo ? ' in arrivo' : ''}</span>` : '';
    return _riga(`f${a.anno}`, a.anno, a.trattenuto != null ? fmtEUR(a.trattenuto) : '—', corpo, !!_apertiFisco[`f${a.anno}`], nota);
  }).join('');

  root.innerHTML = `
    <div class="net-card u-mt-4">
      <div class="lbl2">Imposte pagate sul lavoro</div>
      <div class="num u-fs-30 u-fw-750">${fmtEUR(t.pagato)}</div>
      <div class="meta u-mt-4">di cui <b class="u-c-up">${fmtEUR(t.rimborso)}</b> tornati col 730 (${Math.round(t.quotaRestituita)}%)</div>
    </div>

    ${atteso ? `<div class="card eboll fx-arrivo" id="fis-atteso">
      <div class="body u-f-1">
        <div class="lbl2">Rimborso 730 in arrivo</div>
        <div class="num fx-arrivo-imp">${fmtEURint(atteso.residuo)}</div>
        <div class="meta u-mt-4">redditi ${atteso.anno} · in busta nel ${atteso.presentata}</div>
      </div>
      <div class="eboll-chev">›</div>
    </div>` : ''}

    ${st ? `
    <div class="section-lbl"><span>Prossimo 730 · redditi ${st.anno}</span></div>
    <div class="card">
      <div class="fx-riga saldo fx-primo">
        <span class="n">${st.credito ? 'Credito stimato' : 'Debito stimato'}</span>
        <span class="v num ${st.credito ? 'u-c-up' : 'u-c-down'}">≈ ${fmtEURint(Math.round(st.saldo / 10) * 10)}</span>
      </div>
      <div class="fx-sotto"><span class="n">Reddito imponibile</span><span class="num">${fmtEURint(Math.round(st.imponibile))}</span></div>
      <div class="fx-sotto"><span class="n">IRPEF lorda</span><span class="num">${fmtEURint(Math.round(st.lorda))}</span></div>
      ${st.pluriennali ? `<div class="fx-sotto"><span class="n">Detrazioni edilizie e arredo</span><span class="num">−${fmtEURint(Math.round(st.pluriennali))}</span></div>` : ''}
      ${st.lavDip ? `<div class="fx-sotto"><span class="n">Detrazione lavoro dipendente</span><span class="num">−${fmtEURint(Math.round(st.lavDip))}</span></div>` : ''}
      <div class="fx-sotto"><span class="n">Ritenute in busta</span><span class="num">−${fmtEURint(Math.round(st.ritenute))}</span></div>
      ${st.volontari ? `<div class="fx-sotto"><span class="n">Versamenti volontari dedotti</span><span class="num">${fmtEURint(Math.round(st.volontari))}</span></div>` : ''}
      <div class="fr-sub">Stima dalle buste${st.mancanti ? ` · ${st.mancanti === 1 ? 'una busta stimata' : `${conta(st.mancanti, 'busta', 'buste')} stimate`}` : ''} · senza oneri al 19%</div>
    </div>` : ''}

    ${rigaDed ? `
    <div class="section-lbl"><span>Fondo pensione · deduzione</span></div>
    <div class="card eboll" id="fis-fondo">
      <div class="body u-f-1">
        ${fondo && fondo.spazio > 0 ? `
        <div class="fx-riga fx-primo"><span class="n">Entro il 31/12 puoi ancora dedurre</span><span class="v num">${fmtEURint(Math.round(fondo.spazio))}</span></div>
        ${fondo.risparmio != null ? `<div class="fx-riga"><span class="n">IRPEF risparmiata (${fondo.aliquotaMarginale}%)</span><span class="v num u-c-up">≈ ${fmtEURint(Math.round(fondo.risparmio))}</span></div>` : ''}
        ${fondo.conRecupero ? '<div class="fr-sub">Con il recupero prima occupazione, da chiedere nel 730</div>' : ''}` : `
        <div class="fx-riga fx-primo"><span class="n">${rigaDed.dichiarato ? 'Dedotto' : 'Versato'} nel ${rigaDed.anno}</span><span class="v num">${fmtEURint(Math.round(rigaDed.dedotto))}</span></div>
        <div class="fr-sub">${rigaDed.quota}% del tetto di ${fmtEURint(Math.round(rigaDed.tetto))}</div>`}
      </div>
      <div class="eboll-chev">›</div>
    </div>` : ''}

    ${voci.length ? `
    <div class="section-lbl"><span>Cosa hai pagato</span></div>
    <div class="card">
      <div class="fx-stack">${voci.map(v => `<div class="fx-seg" style="flex:${v.val} 1 0;background:${v.colore}"></div>`).join('')}</div>
      ${voci.map(v => `
        <div class="fx-voce">
          <span class="stip-dot" style="background:${v.colore}"></span>
          <span class="n">${v.nome}</span>
          <b class="num">${fmtEUR(v.val)}</b>
          <span class="p num">${_pct(v.val, t.pagato)}</span>
        </div>`).join('')}
    </div>` : ''}

    <div class="section-lbl"><span>Anno per anno</span>${dichiarazioni().length ? '<span class="act" id="fis-dich">Dichiarazioni ›</span>' : ''}</div>
    <div class="card u-p-2-14-6">${righe || '<div class="empty">Nessun dato</div>'}</div>
  `;

  _legaRighe(root, _apertiFisco);
  root.querySelector('#fis-dich')?.addEventListener('click', () => navigate('fisco-dichiarazioni'));
  root.querySelector('#fis-fondo')?.addEventListener('click', () => navigate('deduzione', { anno: annoDed }));
  root.querySelector('#fis-atteso')?.addEventListener('click', () => navigate('fisco-dichiarazioni', { anno: atteso.anno }));
};

// ═══════════════════════════════════════════════════════════════════════════
// DICHIARAZIONI — un 730 alla volta: dal reddito al rimborso arrivato in busta.
// ═══════════════════════════════════════════════════════════════════════════
let _annoDich = null;

export const renderFiscoDichiarazioni = async (root, params = {}) => {
  document.getElementById('view-title').textContent = 'Dichiarazioni';
  const anni = dichiarazioni().map(d => d.anno).sort((a, b) => b - a);
  if (!anni.length) { root.innerHTML = '<div class="empty">Nessun dato</div>'; return; }
  if (params.anno && anni.includes(Number(params.anno))) _annoDich = Number(params.anno);
  if (_annoDich == null || !anni.includes(_annoDich)) _annoDich = anni[0];
  const s = saldoDichiarazioni();
  const att = attesoAnno(new Date().getFullYear());

  root.innerHTML = `
    <div class="net-card u-mt-4">
      <div class="lbl2">Rimborsato dai 730 · ${conta(s.anni, 'anno', 'anni')}</div>
      <div class="num u-fs-30 u-fw-750">${fmtEURint(s.rimborsatoTotale)}</div>
      <div class="meta u-mt-4">${s.inArrivo
    ? `${fmtEURint(s.incassato)} già in busta · <b class="u-c-up">${fmtEURint(s.inArrivo)}</b> in arrivo`
    : `tutto già in busta · media ${fmtEURint(Math.round(s.mediaRimborso))} l'anno`}</div>
    </div>

    <div class="section-lbl">
      <span>Redditi</span>
      <div class="eyear" id="dich-year">
        <button id="dich-prev" aria-label="Anno precedente">‹</button>
        <span class="num" id="dich-lbl">${_annoDich}</span>
        <button id="dich-next" aria-label="Anno successivo">›</button>
      </div>
    </div>
    <div class="card" id="dich-anno"></div>

    ${att ? `
    <div class="section-lbl"><span>Detrazioni attese nel ${att.anno}</span></div>
    <div class="card">
      ${att.voci.map(v => `
        <div class="fx-rata">
          <span class="n">${escapeHtml(v.tipo)} ${v.annoSpesa}<span class="m"> · rata ${v.rata}/${v.su}</span></span>
          <b class="num">${fmtEUR(v.importo)}</b>
        </div>`).join('')}
      <div class="fx-riga saldo"><span class="n">Totale</span><span class="v num u-c-up">${fmtEUR(att.totale)}</span></div>
      <div class="fr-sub">${att.anno + 1}: ${fmtEUR(att.prossimoAnno)} · ultima rata ${att.ultimoAnno}</div>
    </div>` : ''}
  `;

  const disAnno = () => {
    const p = prospetto730(_annoDich);
    const r = p.rimborso;
    const segno = (riga) => riga.tipo === 'meno' ? '−' : '';
    const corpo = p.righe.map(riga => `
      <div class="fx-riga ${riga.tipo}">
        <span class="n">${riga.nome}</span>
        <span class="v num ${riga.tipo === 'saldo' ? (p.credito ? 'u-c-up' : 'u-c-down') : ''}">${segno(riga)}${fmtEURint(Math.abs(riga.val))}</span>
      </div>
      ${(riga.voci || []).map(v => `<div class="fx-sotto"><span class="n">${v.nome}</span><span class="num">${fmtEURint(v.val)}</span></div>`).join('')}`).join('');
    const rimborso = r && r.previsto ? `
      <div class="fx-riga tappa">
        <span class="n">Rimborso in busta</span>
        <span class="v num u-c-up">${fmtEURint(r.previsto)}</span>
      </div>
      ${Math.abs(r.altro) >= 1 ? `
        <div class="fx-sotto"><span class="n">Credito IRPEF</span><span class="num">${fmtEURint(r.credito)}</span></div>
        <div class="fx-sotto"><span class="n">Addizionali e acconti</span><span class="num">${r.altro > 0 ? '+' : '−'}${fmtEURint(Math.abs(r.altro))}</span></div>` : ''}
      <div class="fr-sub">${_statoRimborso(r)}</div>` : '';
    const extra = `
      <div class="fx-sotto fx-sep"><span class="n">Aliquota reale</span><span class="num">${p.aliquotaReale.toFixed(1).replace('.', ',')}%</span></div>
      ${p.previdenzaInBusta ? `<div class="fx-sotto"><span class="n">Previdenza dedotta in busta</span><span class="num">${fmtEURint(p.previdenzaInBusta)}</span></div>` : ''}
      ${p.risparmioDeduzioni ? `<div class="fx-sotto"><span class="n">Risparmio dalle deduzioni (${p.aliquotaMarginale}%)</span><span class="num">≈ ${fmtEURint(Math.round(p.risparmioDeduzioni))}</span></div>` : ''}
      ${p.note.map(a => `<div class="fr-sub">${escapeHtml(a)}</div>`).join('')}
      ${p.avvisi.map(a => `<div class="fr-sub u-c-warn">${escapeHtml(a)}</div>`).join('')}`;
    root.querySelector('#dich-anno').innerHTML = corpo + rimborso + extra;
  };

  disAnno();
  const vai = (delta) => {
    const i = anni.indexOf(_annoDich) + delta;
    if (i < 0 || i >= anni.length) return;
    _annoDich = anni[i];
    root.querySelector('#dich-lbl').textContent = _annoDich;
    disAnno();
  };
  root.querySelector('#dich-prev').addEventListener('click', () => vai(1));
  root.querySelector('#dich-next').addEventListener('click', () => vai(-1));
};

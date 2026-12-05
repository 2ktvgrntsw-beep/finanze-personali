// investimenti.js — Panoramica investimenti: versato per conto e strumento.
// Traccia solo il VERSATO (non il controvalore di mercato, che l'utente vede nelle
// app delle piattaforme). Tre operazioni: Versa · Sposta · Disinvesti. Il risultato
// realizzato nasce da solo da Sposta e Disinvesti (e dalle plusvalenze storiche).

import { UI_SVG } from '../core/icons.js';
import { state } from '../core/store.js';
import { fmtEUR, escapeHtml, fmtDataBreve } from '../core/utils.js';
import { navigate } from '../core/router.js';
import { apriSheet, rigaContributiFondoHTML } from './shared.js';
import { saldoStimato } from '../services/contiService.js';
import { eContoFondo, contoFondo, contributiBusteFino } from '../services/fondoPensioneService.js';
import {
  versato, strumentiDelConto, storiaDi, ripartizionePerTipologia, risultatiRealizzati, realizzatoAnno, realizzatoTotale, contoDiStrumento,
} from '../services/strumentiService.js';
import { apriVersa, apriSposta, apriDisinvesti } from './operazioniInvestimento.js';

const _segno = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmtEUR(Math.abs(n));

export const renderInvestimenti = async (root) => {
  document.getElementById('view-title').textContent = 'Investimenti';
  const rerender = () => renderInvestimenti(root);

  const contiInv = state.conti.filter(c => c.attivo !== false && c.tipo === 'investimenti')
    .sort((a, b) => (a.ordine ?? 999) - (b.ordine ?? 999));
  // saldoStimato: per il fondo pensione somma anche i contributi delle buste paga
  const totale = contiInv.reduce((s, c) => s + saldoStimato(c), 0);
  // conti con qualcosa dentro (strumenti aperti, buste del fondo o un saldo): gli
  // altri vanno nell'Archivio, insieme agli strumenti chiusi
  const attivi = contiInv.filter(c => strumentiDelConto(c, { anche_chiusi: false }).length || eContoFondo(c) || Math.abs(saldoStimato(c)) >= 0.01);
  const vuoti = contiInv.filter(c => !attivi.includes(c));
  const anno = new Date().getFullYear();
  const realAnno = realizzatoAnno(anno), realTot = realizzatoTotale();
  const nOpAnno = risultatiRealizzati().filter(r => r.data.startsWith(String(anno))).length;
  const chiusi = state.strumenti.filter(s => s.chiuso && contoDiStrumento(s));
  const nAttivi = state.strumenti.filter(s => !s.chiuso && contoDiStrumento(s) && contoDiStrumento(s).attivo !== false).length;

  const rigaStrumento = (s) => {
    const ultima = storiaDi(s)[0];
    const sub = [s.tipologia, ultima ? `ultimo ${fmtDataBreve(ultima.data)}/${ultima.data.slice(2, 4)} · ${_segno(ultima.v)}` : 'nessun movimento'].filter(Boolean).join(' · ');
    return `
      <div class="conto-riga strumento-riga" data-strumento="${s.id}">
        <div class="conto-nome">${escapeHtml(s.nome)}<div class="meta" style="font-size:11.5px;margin-top:2px">${sub}</div></div>
        <div class="conto-saldo num">${fmtEUR(versato(s))}</div>
        <div class="conto-chev">›</div>
      </div>`;
  };

  root.innerHTML = `
    <div class="net-card">
      <div class="lbl">Versato totale</div>
      <div class="big num">${fmtEUR(totale)}</div>
      <div class="sub">
        <div><span class="lbl2">Strumenti</span><b class="num">${nAttivi}</b></div>
        <div><span class="lbl2">Realizzato ${anno}</span><b class="num">${_segno(realAnno)}</b></div>
      </div>
    </div>

    <div class="btn-row" style="margin:14px 0 4px">
      <button class="btn btn-primary" id="op-versa">Versa</button>
      <button class="btn btn-secondary" id="op-sposta">Sposta</button>
      <button class="btn btn-secondary" id="op-disinv">Disinvesti</button>
    </div>

    ${_ripartizioneHTML()}

    ${attivi.map(c => {
      const aperti = strumentiDelConto(c, { anche_chiusi: false }).sort((x, y) => versato(y) - versato(x));
      // un conto con un solo strumento (e niente buste) e' una riga sola: il livello
      // "strumento" li' non aggiunge nulla
      if (!aperti.length && !eContoFondo(c)) {
        return `<div class="card" style="padding:4px 14px;margin-top:10px">
          <div class="conto-riga" data-conto-vuoto="${escapeHtml(c.nome)}">
            <div class="conto-nome">${escapeHtml(c.nome)}<div class="meta" style="font-size:11.5px;margin-top:2px">nessuno strumento aperto</div></div>
            <div class="conto-saldo num">${fmtEUR(saldoStimato(c))}</div>
            <div class="conto-chev">›</div>
          </div></div>`;
      }
      if (aperti.length === 1 && !eContoFondo(c)) {
        const s = aperti[0];
        return `<div class="card" style="padding:4px 14px;margin-top:10px">
          <div class="conto-riga strumento-riga" data-strumento="${s.id}">
            <div class="conto-nome">${escapeHtml(c.nome)}<div class="meta" style="font-size:11.5px;margin-top:2px">${escapeHtml(s.nome)}${s.tipologia ? ' · ' + escapeHtml(s.tipologia) : ''}</div></div>
            <div class="conto-saldo num">${fmtEUR(saldoStimato(c))}</div>
            <div class="conto-chev">›</div>
          </div></div>`;
      }
      return `
      <button type="button" class="section-lbl" data-conto-titolo="${escapeHtml(c.nome)}" aria-label="Apri ${escapeHtml(c.nome)}: andamento del versato" style="width:100%;background:none;border:0;cursor:pointer;font:inherit;color:inherit;text-align:left"><span>${escapeHtml(c.nome)} ›</span><span class="num">${fmtEUR(saldoStimato(c))}</span></button>
      <div class="card" style="padding:4px 14px">
        ${rigaContributiFondoHTML(c, '')}
        ${aperti.map(rigaStrumento).join('')}
      </div>`;
    }).join('') || '<div class="empty">Nessun conto di investimento</div>'}

    <div class="section-lbl"><span>Risultato realizzato</span></div>
    <div class="card" style="padding:4px 14px">
      <div class="conto-riga" data-realizzato="1">
        <div class="conto-nome">${anno}<div class="meta" style="font-size:11.5px;margin-top:2px">${nOpAnno} ${nOpAnno === 1 ? 'operazione' : 'operazioni'}</div></div>
        <div class="conto-saldo num">${_segno(realAnno)}</div><div class="conto-chev">›</div>
      </div>
      <div class="conto-riga" data-realizzato="1">
        <div class="conto-nome">Da sempre</div>
        <div class="conto-saldo num">${_segno(realTot)}</div><div class="conto-chev">›</div>
      </div>
    </div>

    ${chiusi.length || vuoti.length ? `
      <details class="card archivio-inv" style="padding:4px 14px;margin-top:16px">
        <summary class="conto-riga" style="cursor:pointer;list-style:none">
          <div class="conto-nome" style="color:var(--txt-2)">Archivio<div class="meta" style="font-size:11.5px;margin-top:2px">${[chiusi.length ? `${chiusi.length} ${chiusi.length === 1 ? 'strumento chiuso' : 'strumenti chiusi'}` : '', vuoti.length ? `${vuoti.length} ${vuoti.length === 1 ? 'conto vuoto' : 'conti vuoti'}` : ''].filter(Boolean).join(' · ')}</div></div>
          <div class="conto-chev">›</div>
        </summary>
        ${chiusi.map(s => `
          <div class="conto-riga strumento-riga" data-strumento="${s.id}">
            <div class="conto-nome" style="color:var(--txt-2)">${escapeHtml(s.nome)}<div class="meta" style="font-size:11.5px;margin-top:2px">${escapeHtml(contoDiStrumento(s).nome)} · chiuso</div></div>
            <div class="conto-saldo num" style="color:var(--txt-2)">${fmtEUR(versato(s))}</div><div class="conto-chev">›</div>
          </div>`).join('')}
        ${vuoti.map(c => `
          <div class="conto-riga" data-conto-vuoto="${escapeHtml(c.nome)}">
            <div class="conto-nome" style="color:var(--txt-2)">${escapeHtml(c.nome)}<div class="meta" style="font-size:11.5px;margin-top:2px">nessuno strumento aperto · si archivia da Conti e strumenti</div></div>
            <div class="conto-saldo num" style="color:var(--txt-2)">${fmtEUR(saldoStimato(c))}</div><div class="conto-chev">›</div>
          </div>`).join('')}
      </details>` : ''}

    <p class="meta" style="margin:12px 4px">Qui vedi quanto hai <b>versato</b>. Il valore di mercato aggiornato lo trovi nelle app delle piattaforme.</p>
    <div class="btn-row" style="flex-wrap:wrap">
      <button class="btn btn-secondary" id="go-gestione" style="flex:1 1 45%">Conti e strumenti</button>
      <button class="btn btn-secondary" id="go-analisi" style="flex:1 1 45%">Investito nel tempo</button>
    </div>
  `;

  root.querySelector('#op-versa').addEventListener('click', () => apriVersa(null, rerender));
  root.querySelector('#op-sposta').addEventListener('click', () => apriSposta(null, rerender));
  root.querySelector('#op-disinv').addEventListener('click', () => apriDisinvesti(null, rerender));
  root.querySelectorAll('[data-strumento]').forEach(el => el.addEventListener('click', () => navigate('dettaglio-investimento', { strumento: el.dataset.strumento })));
  root.querySelectorAll('[data-fondo-buste]').forEach(el => el.addEventListener('click', () => navigate('stipendi-fondo')));
  // il nome del conto porta al suo dettaglio, con il grafico del versato nel tempo
  // (per il fondo pensione: buste dal 2016 + volontari)
  root.querySelectorAll('[data-conto-titolo]').forEach(el => el.addEventListener('click', () => navigate('dettaglio-investimento', { conto: el.dataset.contoTitolo })));
  root.querySelectorAll('[data-conto-vuoto]').forEach(el => el.addEventListener('click', () => navigate('dettaglio-investimento', { conto: el.dataset.contoVuoto })));
  root.querySelectorAll('[data-realizzato]').forEach(el => el.addEventListener('click', apriRealizzato));
  root.querySelector('#go-gestione').addEventListener('click', () => navigate('conti'));
  root.querySelector('#go-analisi').addEventListener('click', () => navigate('analisi', { macro: 'Investimenti' }));
};

// Come sono ripartiti i soldi fra le tipologie (versato degli strumenti + i
// contributi in busta del fondo pensione). Una barra per tipologia, dalla piu' grande.
const COLORI_TIPOLOGIA = { 'ETF': '#2E9BFF', 'Fondi': '#5FC3FF', 'Azioni': '#22E39A', 'Crypto': '#F5A623', 'Oro': '#E8C547', 'Fondo pensione': '#9D8FFF', 'Da classificare': '#8B96AB' };
const _ripartizioneHTML = () => {
  const r = ripartizionePerTipologia();
  const f = contoFondo();
  if (f) r['Fondo pensione'] = (r['Fondo pensione'] || 0) + contributiBusteFino();
  const voci = Object.entries(r).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const tot = voci.reduce((s, [, v]) => s + v, 0);
  if (voci.length < 2 || !tot) return '';
  return `<div class="section-lbl"><span>Come sono investiti</span></div>
    <div class="card">
      ${voci.map(([t, v]) => {
        const pc = Math.round(v / tot * 100);
        return `<div class="fr-row">
          <div class="fr-head"><span class="fr-nome"><span class="stip-dot" style="background:${COLORI_TIPOLOGIA[t] || '#8B96AB'}"></span> ${escapeHtml(t)}</span><span class="fr-val num">${fmtEUR(v)}</span></div>
          <div class="fr-bar"><div class="fr-fill" style="width:${pc}%;background:${COLORI_TIPOLOGIA[t] || '#8B96AB'}"></div></div>
          <div class="fr-sub">${pc}% del versato</div>
        </div>`;
      }).join('')}
    </div>`;
};

// Elenco delle operazioni che hanno prodotto un risultato realizzato
export const apriRealizzato = () => {
  const lista = risultatiRealizzati();
  apriSheet('Risultato realizzato', `
    ${lista.length ? lista.map(r => `
      <div class="mov" style="cursor:default">
        <div class="ic">${UI_SVG.investimento}</div>
        <div class="body"><div class="d1">${escapeHtml(r.desc)}${r.strumento ? ` · ${escapeHtml(r.strumento)}` : ''}</div><div class="d2">${r.data.split('-').reverse().join('/')}</div></div>
        <div class="amt num" style="color:${r.ris >= 0 ? 'var(--up)' : 'var(--down)'}">${_segno(r.ris)}</div>
      </div>`).join('') : '<div class="empty">Nessuna operazione</div>'}
    <p class="meta" style="margin-top:12px;line-height:1.5">Nasce da solo da <b>Sposta</b> e <b>Disinvesti</b>: è la differenza tra quanto arriva o incassi e il versato che esce. Non è un'entrata: il patrimonio sale perché la liquidità cresce più di quanto cala il versato.</p>
  `);
};

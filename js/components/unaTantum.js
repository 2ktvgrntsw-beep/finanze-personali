// unaTantum.js — Pagina #/una-tantum?anno= (3.60): le spese e le entrate segnate
// "una tantum" in un anno e quanto pesano sul risparmio libero. Si segnano con
// l'interruttore "Una tantum" del movimento (nessuna soglia); qui si tolgono con un
// tocco e toccando un movimento si apre la sua modifica. Numeri: kpiService.unaTantumAnno.

import { navigate } from '../core/router.js';
import { fmtEUR, todayISO, toast } from '../core/utils.js';
import { safeWrite } from '../core/db.js';
import { unaTantumAnno, anniConMovimenti } from '../services/kpiService.js';
import { togliTagBulk, TAG_UNA_TANTUM } from '../services/movimentiService.js';
import { rigaMovimentoHTML, conferma } from './shared.js';

const _pct = (t) => (t == null ? '—' : t.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%');

export const renderUnaTantum = (root, params = {}) => {
  document.getElementById('view-title').textContent = 'Una tantum';
  const oggi = todayISO();
  const anni = anniConMovimenti(oggi);
  const anno = anni.includes(params.anno) ? params.anno : anni[0];
  const i = anni.indexOf(anno);
  const u = unaTantumAnno(anno, oggi);

  const riga = (m) => `
    <div class="ut-row">${rigaMovimentoHTML(m)}
      <button class="ut-act" data-togli="${m.id}">Togli</button>
    </div>`;

  root.innerHTML = `
    <div class="month-nav" style="margin:8px 0 4px">
      <button class="arr" id="ut-prev" ${i < anni.length - 1 ? '' : 'disabled'} aria-label="Anno precedente">‹</button>
      <div class="m">${anno}</div>
      <button class="arr" id="ut-next" ${i > 0 ? '' : 'disabled'} aria-label="Anno successivo">›</button>
    </div>
    <div class="card kpi-hero">
      <div class="meta">Risparmio libero ${anno}${u.periodo.a < `${anno}-12-31` ? ' · finora' : ''}</div>
      <div class="ut-conf">
        <div><div class="kpi-big num">${_pct(u.tassoSenza)}</div><div class="meta">senza una tantum</div></div>
        <div class="ut-vs">→</div>
        <div><div class="kpi-big num ut-alt">${_pct(u.tassoCon)}</div><div class="meta">contandole</div></div>
      </div>
      ${u.entrate || u.spese ? `<div class="ut-tot">
        ${u.entrate ? `<span>Entrate <b class="num" style="color:var(--up)">+${fmtEUR(u.entrate)}</b></span>` : ''}
        ${u.spese ? `<span>Spese <b class="num" style="color:var(--down)">−${fmtEUR(u.spese)}</b></span>` : ''}
      </div>` : ''}
    </div>

    <div class="section-lbl"><span>Segnate · ${u.movimenti.length}</span></div>
    <div class="card ut-list">
      ${u.movimenti.length ? u.movimenti.map(riga).join('')
        : '<div class="meta" style="padding:8px 2px">Nessuna nel ' + anno + '</div>'}
    </div>

    <button class="btn btn-ghost" id="ut-cerca" style="width:100%;margin-top:12px">Cerca un movimento da segnare ›</button>
    <p class="meta" style="margin:10px 4px">Restano nei totali; escono da risparmio libero e desideri.</p>`;

  const vaiAnno = (a) => navigate('una-tantum', { anno: a });
  root.querySelector('#ut-prev').addEventListener('click', () => { if (i < anni.length - 1) vaiAnno(anni[i + 1]); });
  root.querySelector('#ut-next').addEventListener('click', () => { if (i > 0) vaiAnno(anni[i - 1]); });

  root.querySelector('#ut-cerca').addEventListener('click', () => navigate('ricerca'));
  root.querySelectorAll('.ut-row .mov').forEach(el => el.addEventListener('click', () =>
    navigate('modifica', { id: el.dataset.mov })));
  root.querySelectorAll('[data-togli]').forEach(b => b.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!(await conferma('Torna a contare come spesa o entrata normale.', { titolo: 'Togliere "una tantum"?', ok: 'Togli' }))) return;
    if (await safeWrite(() => togliTagBulk([b.dataset.togli], TAG_UNA_TANTUM), 'Tag non tolto')) {
      toast('Non è più una tantum');
      renderUnaTantum(root, { anno });
    }
  }));
};

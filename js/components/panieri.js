// panieri.js — Panieri di voci: sommatorie mirate multi-voce e andamento pluriennale.
// La LISTA è la scheda "Panieri" di Analisi (sezioneHTML + bind, 3.73); il DETTAGLIO è
// una pagina dedicata (rotta 'paniere') col grafico a barre impilate anno per anno,
// riusando il componente dell'Energia. La selezione voci parte dalle MACRO con
// possibilità di scendere in categorie e sottocategorie.

import { state, refreshAll } from '../core/store.js';
import { fmtEUR, fmtEUR0, escapeHtml, toast, uid, nomeMese, conta } from '../core/utils.js';
import { navigate, currentRoute } from '../core/router.js';
import { apriSheet, conferma } from './shared.js';
import { safeWrite, dbAdd, dbDelete } from '../core/db.js';
import { categorieDiUsate, sottocategorieDiUsate, listaMacroUsate } from '../services/categorieService.js';
import { MACRO_INVESTIMENTI } from '../services/strumentiService.js';
import { analisiPaniere, vociPaniereAnno, etichettaVoce, nomeBreve } from '../services/panieriService.js';
import { _barreImpilate } from './energia.js';

const _pct = (pct) => (pct == null ? '' : `<span class="delta ${pct > 0 ? 'ko' : pct < 0 ? 'ok' : 'u-c-txtm3'} num">${pct > 0 ? '+' : ''}${pct}%</span>`);
const _daMese = (am) => `da ${nomeMese(Number(am.slice(5, 7)) - 1).slice(0, 3).toLowerCase()}`;

// ── scheda "Panieri" di Analisi (3.73: prima stava in fondo alla vista Categoria) ──
export const panieriSezioneHTML = () => {
  const anno = String(new Date().getFullYear());
  const righe = state.panieri.map(p => {
    const a = analisiPaniere(p.voci).anni.find(x => x.anno === anno);
    return `<div class="paniere-riga" data-paniere="${escapeHtml(p.id)}" role="button">
      <div class="paniere-nome">${escapeHtml(p.nome)}<span class="paniere-voci">${conta(p.voci.length, 'voce', 'voci')}</span></div>
      <div class="paniere-tot"><b class="num">${fmtEUR0(a ? a.tot : 0)}</b>${a ? _pct(a.confronto.pct) : ''}</div>
      <div class="eboll-chev">›</div>
    </div>`;
  }).join('');
  return `
    <div class="section-lbl u-mt-4"><span>Panieri ${anno}</span><span class="act" id="nuovo-paniere">+ Nuovo</span></div>
    <div class="card u-p-4-14">${righe || '<div class="empty u-p-8-0">Nessun paniere</div>'}</div>`;
};

export const bindPanieri = (root) => {
  const nuovo = root.querySelector('#nuovo-paniere');
  if (nuovo) nuovo.addEventListener('click', () => _sheetPaniere(null, () => navigate('analisi')));
  root.querySelectorAll('[data-paniere]').forEach(el =>
    el.addEventListener('click', () => navigate('paniere', { id: el.dataset.paniere })));
};

// ── pagina dettaglio ──
let _annoPaniere = null;   // anno delle "Voci": si cambia toccando una riga di "Totali per anno"

export const renderPaniere = async (root) => {
  const params = currentRoute().params || {};
  const p = state.panieri.find(x => x.id === params.id);
  if (!p) { navigate('analisi'); return; }
  document.getElementById('view-title').textContent = p.nome;

  const { anni, segmenti } = analisiPaniere(p.voci);
  const annoOggi = String(new Date().getFullYear());
  if (!_annoPaniere || !anni.some(a => a.anno === _annoPaniere)) _annoPaniere = anni.length ? anni[anni.length - 1].anno : annoOggi;
  const sel = anni.find(a => a.anno === _annoPaniere);
  const voci = vociPaniereAnno(p.voci, _annoPaniere);

  const righeAnni = anni.slice().reverse().map(a => `
    <div class="paniere-anno-riga u-cur-pointer ${a.anno === _annoPaniere ? 'on' : ''}" data-anno="${a.anno}" role="button">
      <span class="num anno">${a.anno}${a.incompleto ? ` <i class="paniere-da">${_daMese(a.incompleto)}</i>` : ''}</span>
      <b class="num">${fmtEUR(a.tot)}</b>
      ${a.confronto.pct != null ? _pct(a.confronto.pct) : '<span class="delta u-c-txtm3">—</span>'}
    </div>`).join('');

  root.innerHTML = `
    <div class="card u-mt-4">
      <div class="lbl2 u-mb-8">${_annoPaniere === annoOggi ? `Totale ${annoOggi}` : `Totale ${_annoPaniere}`}</div>
      <div class="num paniere-big">${fmtEUR(sel ? sel.tot : 0)}</div>
      ${sel && sel.confronto.pct != null ? `<div class="meta u-mt-4">${_pct(sel.confronto.pct)} vs ${sel.confronto.prima}${sel.unaTantum ? ' senza una tantum' : ''}</div>` : ''}
      ${sel && sel.unaTantum ? `<div class="meta u-mt-4">di cui una tantum ${fmtEUR(sel.unaTantum)}</div>` : ''}
    </div>

    <div class="section-lbl"><span>Voci ${_annoPaniere}</span></div>
    <div class="card u-p-4-14">${voci.length ? voci.map(v => `
      <div class="paniere-voce">
        <span class="n" title="${escapeHtml(v.percorso)}">${escapeHtml(v.nome)}</span>
        <b class="num">${fmtEUR(v.val)}</b>
        <span class="p num">${v.pct}%</span>
      </div>`).join('') : '<div class="empty u-p-8-0">Nessuna spesa</div>'}</div>

    <div class="section-lbl"><span>Andamento negli anni</span></div>
    <div class="card">
      <div class="elegend">${segmenti.map(sg => `<span><i style="background:${sg.colore}"></i>${escapeHtml(sg.nome)}</span>`).join('')}</div>
      <div class="estack" id="g-paniere"></div>
    </div>

    <div class="section-lbl"><span>Totali per anno</span></div>
    <div class="card u-p-4-14">${righeAnni || '<div class="empty">Nessuna spesa trovata</div>'}</div>

    <button class="btn btn-secondary u-mt-16 u-w-100pc" id="pan-mod">Modifica paniere</button>
  `;

  _barreImpilate(root.querySelector('#g-paniere'),
    anni.map(a => ({ label: `'${a.anno.slice(2)}`, valori: a.valori, tot: a.tot })),
    segmenti, v => fmtEUR(v), v => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v))));

  root.querySelectorAll('[data-anno]').forEach(el => el.addEventListener('click', () => {
    _annoPaniere = el.dataset.anno; renderPaniere(root); window.scrollTo(0, 0);
  }));
  root.querySelector('#pan-mod').addEventListener('click', () => _sheetPaniere(p, () => renderPaniere(root)));
};

// ── sheet creazione/modifica: albero macro -> categorie -> sottocategorie ──
const _sheetPaniere = (esistente, onDone) => {
  // selezione corrente come Set di chiavi 'macro|cat|sub'
  const chiave = (v) => [v.macro, v.cat || '', v.sub || ''].join('|');
  const sel = new Set((esistente ? esistente.voci : []).map(chiave));
  const daChiave = (k) => { const [macro, cat, sub] = k.split('|'); return { macro, ...(cat && { cat }), ...(sub && { sub }) }; };

  // le somme contano solo le SPESE: entrate e investimenti (trasferimenti) non servono
  const macros = listaMacroUsate(true).filter(m => m !== 'Entrate' && m !== MACRO_INVESTIMENTI);
  const contaMacro = (m) => [...sel].filter(k => k.split('|')[0] === m).length;

  const vociHTML = () => macros.map(m => {
    const kM = chiave({ macro: m });
    const cats = categorieDiUsate(m, true);
    return `<div class="pv-blocco">
      <div class="pv-riga liv-0">
        <span class="pv-check ${sel.has(kM) ? 'on' : ''}" data-sel="${escapeHtml(kM)}"></span>
        <span class="pv-nome" data-sel="${escapeHtml(kM)}">${escapeHtml(m)}<span class="pv-badge num" data-badge="${escapeHtml(m)}">${contaMacro(m) || ''}</span></span>
        ${cats.length ? `<span class="pv-exp" data-exp="${escapeHtml(m)}">▾</span>` : ''}
      </div>
      <div class="pv-figli" data-figli="${escapeHtml(m)}" style="display:none">
        ${cats.map(c => {
          const kC = chiave({ macro: m, cat: c });
          const subs = sottocategorieDiUsate(m, c, true);
          return `<div class="pv-riga liv-1">
            <span class="pv-check ${sel.has(kC) ? 'on' : ''}" data-sel="${escapeHtml(kC)}"></span>
            <span class="pv-nome" data-sel="${escapeHtml(kC)}">${escapeHtml(c)}</span>
            ${subs.length ? `<span class="pv-exp" data-exp="${escapeHtml(m + '|' + c)}">▾</span>` : ''}
          </div>
          <div class="pv-figli" data-figli="${escapeHtml(m + '|' + c)}" style="display:none">
            ${subs.map(su => {
              const kS = chiave({ macro: m, cat: c, sub: su });
              return `<div class="pv-riga liv-2">
                <span class="pv-check ${sel.has(kS) ? 'on' : ''}" data-sel="${escapeHtml(kS)}"></span>
                <span class="pv-nome" data-sel="${escapeHtml(kS)}">${escapeHtml(su)}</span>
              </div>`;
            }).join('')}
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }).join('');

  apriSheet(esistente ? 'Modifica paniere' : 'Nuovo paniere', `
    <label class="meta">Nome</label>
    <input id="pan-nome" class="sheet-input" placeholder="Es. Auto, Casa, Vacanze…" value="${esistente ? escapeHtml(esistente.nome) : ''}">
    <label class="meta pv-titolo">Voci scelte</label>
    <div class="pv-scelte" id="pan-scelte"></div>
    <label class="meta pv-titolo">Aggiungi o togli</label>
    <div class="pv-albero">${vociHTML()}</div>
    <button class="btn btn-primary u-mt-12" id="pan-salva">Salva paniere</button>
    ${esistente ? '<button class="btn btn-ghost pv-elimina u-w-100pc" id="pan-del">Elimina paniere</button>' : ''}
  `, (body, chiudi) => {
    const vociSel = () => Array.from(sel).map(daChiave);
    // le voci scelte in cima (con ✕) e il conteggio accanto a ogni macro
    const aggiornaConta = () => {
      const vs = vociSel();
      body.querySelector('#pan-scelte').innerHTML = vs.length
        ? vs.map(v => `<span class="chip on" data-togli="${escapeHtml(chiave(v))}" title="${escapeHtml(etichettaVoce(v))}">${escapeHtml(nomeBreve(v, vs))} ✕</span>`).join('')
        : '<span class="meta">Nessuna</span>';
      body.querySelectorAll('[data-badge]').forEach(b => { b.textContent = contaMacro(b.dataset.badge) || ''; });
      body.querySelectorAll('[data-togli]').forEach(el => el.addEventListener('click', () => {
        sel.delete(el.dataset.togli);
        body.querySelectorAll(`.pv-check[data-sel="${CSS.escape(el.dataset.togli)}"]`).forEach(x => x.classList.remove('on'));
        aggiornaConta();
      }));
    };
    aggiornaConta();
    const del = body.querySelector('#pan-del');
    if (del) del.addEventListener('click', async () => {
      if (!(await conferma(`Eliminare il paniere "${esistente.nome}"? I movimenti non vengono toccati.`, { danger: true, ok: 'Elimina' }))) return;
      const ok = await safeWrite(async () => { await dbDelete('panieri', esistente.id); await refreshAll(); }, 'Paniere non eliminato');
      if (!ok) return;
      chiudi(); toast('Paniere eliminato'); navigate('analisi');
    });
    // toggle selezione (check o nome)
    body.querySelectorAll('[data-sel]').forEach(el => el.addEventListener('click', () => {
      const k = el.dataset.sel;
      if (sel.has(k)) sel.delete(k); else sel.add(k);
      body.querySelectorAll(`[data-sel="${CSS.escape(k)}"]`).forEach(x => {
        if (x.classList.contains('pv-check')) x.classList.toggle('on', sel.has(k));
      });
      aggiornaConta();
    }));
    // expand/collapse
    body.querySelectorAll('[data-exp]').forEach(el => el.addEventListener('click', () => {
      const fig = body.querySelector(`[data-figli="${CSS.escape(el.dataset.exp)}"]`);
      const aperto = fig.style.display !== 'none';
      fig.style.display = aperto ? 'none' : 'block';
      el.textContent = aperto ? '▾' : '▴';
    }));
    // salvataggio
    body.querySelector('#pan-salva').addEventListener('click', async () => {
      const nome = body.querySelector('#pan-nome').value.trim();
      if (!nome) { toast('Dai un nome al paniere'); return; }
      if (!sel.size) { toast('Seleziona almeno una voce'); return; }
      const voci = vociSel();
      const record = { id: esistente ? esistente.id : uid(), nome, voci };
      const ok = await safeWrite(async () => { await dbAdd('panieri', record); await refreshAll(); }, 'Paniere non salvato');
      if (!ok) return;
      chiudi(); toast(esistente ? 'Paniere aggiornato' : 'Paniere creato');
      onDone();
    });
  });
};

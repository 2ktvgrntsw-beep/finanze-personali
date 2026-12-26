// ricerca.js — Ricerca full-text con totale aggregato + selezione multipla e
// modifica massiva di qualsiasi campo (categoria, conto, da/a conto, descrizione, tag).

import { iconaCategoria } from '../services/iconeService.js';
import { fmtEUR, escapeHtml, fmtGiornoMese, fmtNum, conta } from '../core/utils.js';
import { iconaTipo, UI_SVG } from '../core/icons.js';
import { navigate } from '../core/router.js';
import { state } from '../core/store.js';
import { SENZA, cercaMovimenti, partiSottotitolo } from '../services/movimentiService.js';
import { contoPrincipale } from '../services/contiService.js';
import { elencoTag } from '../services/tagService.js';
import { FILTRI_VUOTI, SENZA_SUB_FILTRO, TIPI, filtriPerRicerca, periodiRapidi, annoIntero, anniMovimenti, contiMovimenti, vociFiltro } from '../services/filtriService.js';
import { apriSheet, grigliaCategorieHTML } from './shared.js';
import { creaSelezione } from './selezioneMultipla.js';

let _ultimiRisultati = [];
let _sel = null;        // controller selezione multipla condiviso
let _preserva = false;  // true quando si apre una modifica dai risultati: al ritorno
                        // (history.back) la ricerca NON va azzerata
// STATO PERSISTENTE: query e filtri sopravvivono alla navigazione — tornando
// dalla modifica di un movimento ritrovi la ricerca esattamente com'era.
let _q = '';
let _filtri = { ...FILTRI_VUOTI };
const PASSO_RIGHE = 100;   // righe mostrate per volta
let _limite = PASSO_RIGHE, _chiaveLimite = '';

export const renderRicerca = async (root, params = {}) => {
  document.getElementById('view-title').textContent = 'Cerca';
  if (_sel) _sel.esciSilenzioso();

  // La ricerca riparte PULITA a ogni ingresso: query e filtri non devono
  // sopravvivere al cambio pagina. DUE eccezioni: (a) parametri passati
  // esplicitamente (es. arrivo da Analisi con categoria preimpostata);
  // (b) ritorno da una modifica aperta DAI RISULTATI (Annulla/Salva fanno
  // history.back): lì query e filtri devono restare come l'utente li aveva.
  if (_preserva) {
    _preserva = false;   // consumo il flag: vale per un solo ritorno
  } else {
    const arrivati = Object.fromEntries(Object.keys(FILTRI_VUOTI).filter(k => params[k] !== undefined).map(k => [k, params[k]]));
    if (params.q) _q = params.q; else if (!Object.keys(arrivati).length) _q = '';
    _filtri = { ...FILTRI_VUOTI, ...arrivati };
  }

  root.innerHTML = `
    <div class="searchbar">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
      <input id="q" placeholder="Es. bar, hotel" aria-label="Cerca nella descrizione" value="${escapeHtml(_q)}" autocomplete="off">
      <button id="q-clear" class="q-clear" aria-label="Cancella ricerca" style="display:${_q ? 'flex' : 'none'}">
        <svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div id="filtri" class="filtri"></div>
    <div id="ris"></div>
  `;

  const inp = root.querySelector('#q');
  const box = root.querySelector('#ris');

  const clearBtn = root.querySelector('#q-clear');

  // controller selezione multipla: onChange ri-esegue la ricerca (che ridisegna la lista).
  // setOnChange a OGNI render: esegui() cattura il DOM corrente (inp, box) e senza
  // ri-aggancio il tasto Seleziona smetterebbe di funzionare dalla seconda visita.
  if (!_sel) _sel = creaSelezione(() => esegui());
  else _sel.setOnChange(() => esegui());

  const esegui = () => {
    _q = inp.value;
    if (clearBtn) clearBtn.style.display = _q ? 'flex' : 'none';
    const { risultati, totali, count } = cercaMovimenti(_q, filtriPerRicerca(_filtri));
    _ultimiRisultati = risultati;
    const attivi = Object.values(_filtri).some(Boolean);
    if (!_q.trim() && !attivi) { box.innerHTML = '<div class="empty">Cerca tra tutti i movimenti</div>'; return; }
    if (!count) { box.innerHTML = `<div class="empty"><div class="big-ic">${UI_SVG.lente}</div>Nessun risultato</div>`; return; }

    // totali SEPARATI per tipo: la somma è sempre leggibile anche con risultati misti
    const pezzi = [];
    if (totali.spese > 0) pezzi.push(`<span class="sp num">−${fmtEUR(totali.spese)}</span> spese`);
    if (totali.entrate > 0) pezzi.push(`<span class="en num">+${fmtEUR(totali.entrate)}</span> entrate`);
    if (totali.trasf > 0) pezzi.push(`<span class="tr num">⇄ ${fmtEUR(totali.trasf)}</span> accantonati`);

    const selMode = _sel && _sel.attiva();
    const toolbar = selMode
      ? _sel.toolbarHTML()
      : `<div class="search-summary"><div class="summary-head"><div class="n">${conta(count, 'movimento trovato', 'movimenti trovati')}</div>${count ? `<button class="sel-mini" id="attiva-sel" aria-label="Seleziona risultati"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 12l2.2 2.2L15.5 9.5"/></svg></button>` : ''}</div><div style="font-size:14.5px;line-height:1.7">${pezzi.join(' · ') || '—'}</div></div>`;

    // si parte da 100 righe; una ricerca nuova riparte da capo
    const chiave = JSON.stringify([_q, _filtri]);
    if (chiave !== _chiaveLimite) { _chiaveLimite = chiave; _limite = PASSO_RIGHE; }
    const principale = contoPrincipale()?.nome;
    box.innerHTML = toolbar + '<div>' + risultati.slice(0, _limite).map(m => {
      const segno = m.tipo === 'spesa' ? '−' : m.tipo === 'entrata' ? '+' : '⇄ ';
      const cls = m.tipo === 'spesa' ? 'sp' : m.tipo === 'entrata' ? 'en' : 'tr';
      const icona = m.macro ? iconaCategoria(m.macro, m.cat, m.sub) : iconaTipo(m.tipo);
      const { testo: classif, conto } = partiSottotitolo(m, principale);
      const isSel = selMode && _sel.ha(m.id);
      return `<div class="mov tipo-${m.tipo} ${selMode ? 'selectable' : ''} ${isSel ? 'sel' : ''}" data-mov="${m.id}">
        ${selMode ? `<div class="selbox">${isSel ? '✓' : ''}</div>` : ''}
        <div class="ic">${icona}</div>
        <div class="body"><div class="d1">${escapeHtml(m.desc || classif)}</div><div class="d2"><span class="cnt">${fmtGiornoMese(m.data)} ${m.data.slice(0, 4)} · </span><span class="cls">${escapeHtml(classif)}</span>${conto ? ` <span class="cnt">· ${escapeHtml(conto)}</span>` : ''}</div></div>
        <div class="amt ${cls} num">${segno}${fmtEUR(m.imp)}</div>
      </div>`;
    }).join('') + '</div>' + (count > _limite ? `<button class="btn btn-secondary" id="ris-altri">Mostra altri (${fmtNum(count - _limite)})</button>` : '');
    const altri = box.querySelector('#ris-altri');
    if (altri) altri.addEventListener('click', () => { _limite += PASSO_RIGHE; esegui(); });

    // interazioni righe: tap (modifica o toggle selezione) + long-press (avvia selezione)
    box.querySelectorAll('[data-mov]').forEach(el => {
      const id = el.dataset.mov;
      let longTimer = null, longFired = false;
      const clearLong = () => { if (longTimer) { clearTimeout(longTimer); longTimer = null; } };
      const start = () => {
        longFired = false;
        if (!_sel.attiva()) longTimer = setTimeout(() => {
          longFired = true;
          if (navigator.vibrate) navigator.vibrate(15);
          _sel.avvia(id);
        }, 500);
      };
      el.addEventListener('touchstart', start, { passive: true });
      el.addEventListener('touchend', clearLong);
      el.addEventListener('touchmove', clearLong, { passive: true });
      el.addEventListener('mousedown', start);
      el.addEventListener('mouseup', clearLong);
      el.addEventListener('mouseleave', clearLong);
      el.addEventListener('click', () => {
        if (longFired) return;
        if (_sel.attiva()) { _sel.toggle(id); return; }
        _preserva = true;   // al ritorno (Annulla/Salva -> back) la ricerca resta
        navigate('modifica', { id });
      });
    });

    const attiva = box.querySelector('#attiva-sel');
    if (attiva) attiva.addEventListener('click', () => _sel.avvia());
    if (selMode) _sel.bindToolbar(box, risultati.map(m => m.id));
  };

  inp.addEventListener('input', esegui);

  // X per cancellare rapidamente la ricerca
  if (clearBtn) clearBtn.addEventListener('click', () => {
    inp.value = '';
    _q = '';
    esegui();
    inp.focus();
  });

  // i filtri: uno per bottone, con il valore scelto in vista e la ✕ per toglierlo
  const barra = root.querySelector('#filtri');
  const disegnaFiltri = () => {
    const voci = vociFiltro(_filtri), accesi = voci.filter(v => v.valore).length;
    barra.innerHTML = voci.map(v => `<span class="filtro ${v.valore ? 'on' : ''}">
      <button data-filtro="${v.id}" aria-label="${escapeHtml(v.valore ? `${v.nome}: ${v.valore}` : v.nome)}">${escapeHtml(v.valore || v.nome)}</button>${v.valore ? `<button class="via" data-via="${v.id}" aria-label="Togli ${v.nome}">✕</button>` : ''}</span>`).join('')
      + (accesi > 1 ? '<button class="filtri-azzera" id="f-reset">Azzera</button>' : '');
    barra.querySelectorAll('[data-filtro]').forEach(b => b.addEventListener('click', () => {
      inp.blur();
      _SCHEDE[b.dataset.filtro](cambia, () => cercaMovimenti(_q, filtriPerRicerca(_filtri)).count);
    }));
    barra.querySelectorAll('[data-via]').forEach(b => b.addEventListener('click', () =>
      cambia(Object.fromEntries(voci.find(v => v.id === b.dataset.via).campi.map(c => [c, ''])))));
    barra.querySelector('#f-reset')?.addEventListener('click', () => cambia(FILTRI_VUOTI));
  };
  const cambia = (patch) => { _filtri = { ..._filtri, ...patch }; disegnaFiltri(); esegui(); };

  disegnaFiltri();
  esegui();
  // il focus solo quando parti da zero: tornando dalla modifica NON ruba la vista dei risultati
  if (!_q && !Object.values(_filtri).some(Boolean)) setTimeout(() => inp.focus(), 100);
};

// ---- Le schede dei filtri. Una scelta secca si applica e chiude; periodo, categoria e
// importo si affinano, e il bottone in fondo dice quanti movimenti restano.
const _bottone = '<button class="btn btn-primary u-mt-18" id="f-vedi"></button>';
const _conta = (body, chiudi, quanti) => {
  const b = body.querySelector('#f-vedi');
  b.onclick = chiudi;
  const attivi = vociFiltro(_filtri).some(v => v.valore) || _q.trim();
  b.textContent = attivi ? `Vedi ${conta(quanti(), 'movimento', 'movimenti')}` : 'Chiudi';
};
const _elenco = (titolo, campo, voci) => (cambia) => apriSheet(titolo, `<div class="card menu">${voci().map(([v, t, n]) =>
  `<button type="button" class="menu-riga" data-val="${escapeHtml(v)}" aria-pressed="${_filtri[campo] === v}"><span class="mt">${escapeHtml(t)}</span>${n ? `<span class="mc num">${fmtNum(n)}</span>` : ''}${_filtri[campo] === v ? '<span class="filtro-si">✓</span>' : ''}</button>`).join('')
  || '<div class="empty">Nessuna voce</div>'}</div>`, (body, chiudi) =>
  body.querySelectorAll('[data-val]').forEach(b => b.addEventListener('click', () => {
    cambia({ [campo]: _filtri[campo] === b.dataset.val ? '' : b.dataset.val });
    chiudi();
  })));

const _periodo = (cambia, quanti) => apriSheet('Periodo', '', (body, chiudi) => {
  const pronti = [...periodiRapidi(), ...anniMovimenti().map(a => ({ nome: a, ...annoIntero(a) }))];
  const chip = (p, i) => `<button type="button" class="chip ${p.da === _filtri.da && p.a === _filtri.a ? 'on' : ''}" data-p="${i}">${p.nome}</button>`;
  body.innerHTML = `<div class="filtri-pronti">${pronti.slice(0, 4).map(chip).join('')}</div>
    <div class="filtri-pronti anni">${pronti.slice(4).map((p, i) => chip(p, i + 4)).join('')}</div>
    <div class="filtri-2col u-mt-12">
      <label class="meta">Dal<input type="date" id="f-da" value="${_filtri.da}" class="sheet-input"></label>
      <label class="meta">Al<input type="date" id="f-a" value="${_filtri.a}" class="sheet-input"></label>
    </div>${_bottone}`;
  body.querySelectorAll('[data-p]').forEach(b => b.addEventListener('click', () => {
    const { da, a } = pronti[b.dataset.p], tolto = da === _filtri.da && a === _filtri.a;
    cambia(tolto ? { da: '', a: '' } : { da, a });
    chiudi();
  }));
  for (const k of ['da', 'a']) body.querySelector(`#f-${k}`).addEventListener('change', (e) => { cambia({ [k]: e.target.value }); _conta(body, chiudi, quanti); });
  _conta(body, chiudi, quanti);
});

const _importo = (cambia, quanti) => apriSheet('Importo', `<div class="filtri-2col">
    <label class="meta">Da €<input type="text" inputmode="decimal" id="f-min" value="${escapeHtml(_filtri.min)}" class="sheet-input"></label>
    <label class="meta">A €<input type="text" inputmode="decimal" id="f-max" value="${escapeHtml(_filtri.max)}" class="sheet-input"></label>
  </div>${_bottone}`, (body, chiudi) => {
  for (const k of ['min', 'max']) body.querySelector(`#f-${k}`).addEventListener('input', (e) => { cambia({ [k]: e.target.value }); _conta(body, chiudi, quanti); });
  _conta(body, chiudi, quanti);
});

// Un livello per volta: gruppo, poi categoria, poi sottocategoria. Quello gia' scelto sta in
// alto e si toglie da li'. Solo voci che hanno davvero dei movimenti.
const _categoria = (cambia, quanti) => apriSheet('Categoria', '', (body, chiudi) => {
  const disegna = () => {
    const { macro, cat, sub } = _filtri, campo = !macro ? 'macro' : !cat ? 'cat' : 'sub';
    const dentro = state.movimenti.filter(m => (!macro || m.macro === macro) && (!cat || m.cat === cat));
    const nomi = [...new Set(dentro.map(m => m[campo]).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'it'));
    const senza = campo === 'sub' && nomi.length && dentro.some(m => !m.sub);
    const scelti = [['macro', macro], ['cat', cat], ['sub', sub === SENZA_SUB_FILTRO ? SENZA.sub : sub]].filter(x => x[1]);
    body.innerHTML = `${scelti.length ? `<div class="filtri">${scelti.map(([k, n]) =>
      `<span class="filtro on"><button data-su="${k}" aria-label="Togli ${escapeHtml(n)}">${escapeHtml(n)} ✕</button></span>`).join('')}</div>` : ''}
      ${sub ? '' : grigliaCategorieHTML(nomi, n => `data-val="${escapeHtml(n)}" role="button"`, { dentro: { macro, cat },
        coda: senza ? `<div class="cat-cell nuova" data-val="${SENZA_SUB_FILTRO}" role="button"><span>${SENZA.sub}</span></div>` : '' })}
      ${_bottone}`;
    const vai = (patch) => { cambia(patch); disegna(); };
    body.querySelectorAll('[data-val]').forEach(c => c.addEventListener('click', () => vai({ [campo]: c.dataset.val })));
    body.querySelectorAll('[data-su]').forEach(b => b.addEventListener('click', () =>
      vai({ macro: { macro: '', cat: '', sub: '' }, cat: { cat: '', sub: '' }, sub: { sub: '' } }[b.dataset.su])));
    _conta(body, chiudi, quanti);
  };
  disegna();
});

const _SCHEDE = {
  periodo: _periodo, categoria: _categoria, importo: _importo,
  tipo: _elenco('Tipo', 'tipo', () => TIPI),
  conto: _elenco('Conto', 'conto', () => contiMovimenti().map(c => [c, c])),
  tag: _elenco('Tag', 'tag', () => elencoTag().filter(t => t.movimenti).map(t => [t.nome, t.nome, t.movimenti])),
};

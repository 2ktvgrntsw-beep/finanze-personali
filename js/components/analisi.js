// analisi.js — Analisi approfondita.
// Tre modi di guardare, protagonista "una categoria nel tempo":
//  1. Categoria nel tempo (film): scegli una categoria, la segui anno per anno (a barre),
//     con drill nei sotto-livelli. È la vista principale.
//  2. Un anno (fotografia): scegli un anno, vedi tutte le categorie.
//  3. Tag: confronto tra tag (pronto per quando ci saranno).

import { state } from '../core/store.js';
import { fmtEUR, fmtEUR0, escapeHtml, nomeMese, annoDi, todayISO } from '../core/utils.js';
import { iconaMacro, UI_SVG } from '../core/icons.js';
import { navigate, buildHash } from '../core/router.js';
import { abilitaSwipeIndietro } from './shared.js';
import { spesePerAnno, aggregaPerLivello, soloSpese, tipoPrevalenteMacro, confrontoAnnoPrima, eUnaTantum } from '../services/movimentiService.js';
import { panieriSezioneHTML, bindPanieri } from './panieri.js';
import { listaMacro, categoriaHaSub } from '../services/categorieService.js';
import { andamentoCardHTML, bindAndamento } from './andamento.js';
import { elencoTag, viaggiAConfronto } from '../services/tagService.js';
import { apriGestioneTag } from './tag.js';

let _tab = 'categoria';   // 'categoria' | 'anno' | 'tag' | 'panieri'
let _annoSel = String(new Date().getFullYear());
// stato drill per la vista "categoria nel tempo"
let _cMacro = '', _cCat = '', _cSub = '', _cAnno = '', _cTipo = 'spesa';
let _tagSel = new Set();   // tag selezionati per l'analisi incrociata
let _tagQuery = '';       // testo digitato nella barra tag
let _tagAnno = '';        // anno selezionato nel grafico a barre dell'analisi tag
const _norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Apre l'analisi per tag con un tag già selezionato (dalla gestione dei tag).
export const apriAnalisiTag = (nome = null) => {
  _tab = 'tag';
  _tagSel = new Set(nome ? [nome] : []);
  _tagQuery = '';
  _tagAnno = '';
  navigate('analisi');
};

export const renderAnalisi = async (root, params = {}) => {
  // Il drill di categoria viaggia nell'HASH: così il breadcrumb sta nell'header
  // e lo swipe-back dal bordo di iOS funziona.
  _cMacro = params.macro || '';
  _cCat = params.cat || '';
  _cSub = params.sub || '';
  // un drill di categoria (anche da altre pagine) vive nella vista Categoria
  if (_cMacro) _tab = 'categoria';
  // senza drill attivo, l'header torna pulito (titolo e back nascosti)
  if (!_cMacro) {
    const vt0 = document.getElementById('view-title');
    const bb0 = document.getElementById('btn-back');
    if (vt0) vt0.style.display = 'none';
    if (bb0) bb0.style.display = 'none';
  }
  // tab Categoria/Anno/Tag NELL'HEADER (come Settimana/Mese/Anno nelle altre pagine)
  const headSeg = document.getElementById('head-seg');
  if (headSeg) {
    headSeg.innerHTML = `<div class="seg">
      <button data-t="categoria" class="${_tab === 'categoria' ? 'on' : ''}">Categoria</button>
      <button data-t="anno" class="${_tab === 'anno' ? 'on' : ''}">Anno</button>
      <button data-t="tag" class="${_tab === 'tag' ? 'on' : ''}">Tag</button>
      <button data-t="panieri" class="${_tab === 'panieri' ? 'on' : ''}">Panieri</button>
    </div>`;
    headSeg.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      _tab = b.dataset.t;
      // il cambio tab esce dall'eventuale drill (hash pulito)
      if (_cMacro) { location.hash = buildHash('analisi', {}); return; }
      renderAnalisi(root);
    }));
  }
  root.innerHTML = `<div id="analisi-body"></div>`;
  const body = root.querySelector('#analisi-body');
  if (_tab === 'categoria') _renderCategoriaTempo(body, root);
  else if (_tab === 'anno') _renderAnno(body, root);
  else if (_tab === 'tag') _renderTag(body, root);
  else { body.innerHTML = panieriSezioneHTML(); bindPanieri(body); }
};

// ---- VISTA PROTAGONISTA: una categoria nel tempo ----
const _renderCategoriaTempo = (body, root) => {
  const macros = listaMacro();

  // se non ho ancora scelto una macro, mostro la griglia di scelta
  if (!_cMacro) {
    body.innerHTML = `
      <div class="cat-grid compatta">
        ${macros.map(m => `<div class="cat-cell" data-macro="${escapeHtml(m)}"><div class="ci">${iconaMacro(m)}</div><span>${escapeHtml(m)}</span></div>`).join('')}
      </div>
      ${andamentoCardHTML()}`;
    body.querySelectorAll('[data-macro]').forEach(el => el.addEventListener('click', () => { location.hash = buildHash('analisi', { macro: el.dataset.macro }); }));
    bindAndamento(body);
    return;
  }

  // livello corrente
  const livello = _cSub ? 'movimenti' : _cCat ? 'sub' : 'cat';
  const filtroDesc = [_cMacro, _cCat, _cSub].filter(Boolean).join(' › ');

  // determina il tipo di movimento prevalente per questa macro:
  // così "Entrate" mostra le entrate e "Investimenti" i trasferimenti (non solo le spese).
  const tipoMacro = tipoPrevalenteMacro(_cMacro);
  _cTipo = tipoMacro;   // tipo dominante della macro analizzata (per la Cerca coerente)
  const filtraTipo = (m) => m.tipo === tipoMacro;

  // totale per anno del ramo selezionato
  const perAnno = {};
  for (const m of state.movimenti) {
    if (!filtraTipo(m)) continue;
    if (m.macro !== _cMacro) continue;
    if (_cCat && m.cat !== _cCat) continue;
    if (_cSub && m.sub !== _cSub) continue;
    const a = annoDi(m.data);
    perAnno[a] = (perAnno[a] || 0) + m.imp;
  }
  const anni = Object.keys(perAnno).sort();
  const maxVal = anni.length ? Math.max(...anni.map(a => perAnno[a])) : 1;
  const totale = Object.values(perAnno).reduce((s, v) => s + v, 0);

  // ANNO IN CORSO: non e' un anno come gli altri e non va trattato come tale.
  // La media per anno lo esclude (undici mesi di gennaio-novembre abbassavano la
  // media di tutti), e il confronto con l'anno prima si fa a PARITA' DI CALENDARIO.
  // Senza, a settembre l'app confrontava otto mesi contro dodici e annunciava un -57%
  // che era solo il calendario: il confronto onesto gennaio-agosto diceva -35%.
  const annoOggi = String(new Date().getFullYear());
  const anniCompleti = anni.filter(a => a !== annoOggi);
  const mediaAnnua = anniCompleti.length
    ? anniCompleti.reduce((s, a) => s + perAnno[a], 0) / anniCompleti.length
    : (anni.length ? totale / anni.length : 0);

  // anno selezionato (default: l'ultimo disponibile). Navigabile con le frecce.
  if (!_cAnno || !anni.includes(_cAnno)) _cAnno = anni.length ? anni[anni.length - 1] : String(new Date().getFullYear());
  const idxAnno = anni.indexOf(_cAnno);
  const prevAnno = idxAnno > 0 ? anni[idxAnno - 1] : null;
  const nextAnno = idxAnno >= 0 && idxAnno < anni.length - 1 ? anni[idxAnno + 1] : null;
  const totaleAnno = perAnno[_cAnno] || 0;
  // etichetta e colore in base al TIPO della macro: le entrate sono verdi,
  // gli investimenti azzurri, le spese rosse. Il delta segue la logica giusta:
  // per le entrate crescere è positivo, per le spese è negativo.
  const lblTipo = tipoMacro === 'entrata' ? 'Entrate' : tipoMacro === 'trasferimento' ? 'Investito' : 'Spesa';
  const clsTipo = tipoMacro === 'entrata' ? 'en' : tipoMacro === 'trasferimento' ? 'tr' : 'sa';
  const colTipo = tipoMacro === 'entrata' ? 'var(--up)' : tipoMacro === 'trasferimento' ? 'var(--transfer)' : 'var(--accent)';
  let deltaAnno = '';
  if (prevAnno) {
    const filtro = (m) => filtraTipo(m) && m.macro === _cMacro && (!_cCat || m.cat === _cCat) && (!_cSub || m.sub === _cSub);
    const c = confrontoAnnoPrima(filtro, _cAnno);
    if (c.pct != null) {
      const buono = tipoMacro === 'spesa' ? c.pct <= 0 : c.pct >= 0;
      deltaAnno = `<div class="delta ${c.pct === 0 ? 'u-c-txtm3' : buono ? 'better' : 'worse'} num u-mt-4">${c.pct > 0 ? '+' : ''}${c.pct}% vs ${c.prima}</div>`;
    }
  }

  // sotto-voci per il drill — filtrate sull'ANNO SELEZIONATO (si aggiornano con le frecce)
  let sottoVoci = [];
  if (livello === 'cat') {
    const agg = {};
    for (const m of state.movimenti.filter(m => filtraTipo(m) && m.macro === _cMacro && annoDi(m.data) === _cAnno)) {
      const k = m.cat || '(senza)'; agg[k] = (agg[k] || 0) + m.imp;
    }
    sottoVoci = Object.entries(agg).map(([nome, tot]) => ({ nome, tot })).sort((a, b) => b.tot - a.tot);
  } else if (livello === 'sub') {
    const agg = {};
    for (const m of state.movimenti.filter(m => filtraTipo(m) && m.macro === _cMacro && m.cat === _cCat && annoDi(m.data) === _cAnno)) {
      const k = m.sub || '(senza)'; agg[k] = (agg[k] || 0) + m.imp;
    }
    sottoVoci = Object.entries(agg).map(([nome, tot]) => ({ nome, tot })).sort((a, b) => b.tot - a.tot);
  }
  const maxSotto = sottoVoci.length ? sottoVoci[0].tot : 1;

  // header PULITO (solo i tab centrati): il nome della categoria vive DENTRO
  // la card delle statistiche, col percorso cliccabile per risalire di livello.
  const vt = document.getElementById('view-title');
  const bb = document.getElementById('btn-back');
  if (vt) { vt.style.display = 'none'; vt.onclick = null; }
  if (bb) bb.style.display = 'none';
  const suDiLivello = () => {
    if (_cSub) location.hash = buildHash('analisi', { macro: _cMacro, cat: _cCat });
    else if (_cCat) location.hash = buildHash('analisi', { macro: _cMacro });
    else location.hash = buildHash('analisi', {});
  };

  body.innerHTML = `
    <div class="month-nav u-m-8-0-4">
      <button class="arr" id="ca-prev" ${prevAnno ? '' : 'disabled'}>‹</button>
      <div class="m">${_cAnno}</div>
      <button class="arr" id="ca-next" ${nextAnno ? '' : 'disabled'}>›</button>
    </div>

    <div class="triple u-fd-column u-p-0">
      <div class="card-crumb card-crumb-center" id="card-crumb">
        ${_cCat || _cSub ? '<span class="cc-up">‹</span>' : ''}
        <span class="cc-nome">${escapeHtml(_cSub || _cCat || _cMacro)}</span>
        ${_cCat ? `<span class="cc-ctx">${escapeHtml(_cMacro)}${_cSub ? ' › ' + escapeHtml(_cCat) : ''}</span>` : ''}
      </div>
      <div style="display:flex;width:100%">
      <div class="cell"><div class="lbl">${lblTipo} ${_cAnno === String(new Date().getFullYear()) ? `al ${_giornoOggi()}` : _cAnno}</div><div class="val ${clsTipo} num">${fmtEUR(totaleAnno)}</div>${deltaAnno}</div>
      <div class="cell"><div class="lbl">Media/anno</div><div class="val sa num">${fmtEUR0(mediaAnnua)}</div></div>
      <div class="cell"><div class="lbl">Totale ${anni.length} anni</div><div class="val sa num">${fmtEUR0(totale)}</div></div>
      </div>
    </div>

    <div class="yearchart">
      <div class="yc-bars">${anni.map(a => `
        <div class="yb ${a === _cAnno ? 'on' : ''}" data-anno-bar="${a}" title="${a}: ${fmtEUR(perAnno[a])}">
          <div class="col" style="height:${Math.max(1.5, perAnno[a] / maxVal * 100)}%${a === _cAnno && tipoMacro !== 'spesa' ? ';background:' + colTipo : ''}"></div>
          <span>'${a.slice(2)}</span>
        </div>`).join('')}</div>
      <div id="cat-tip" class="meta" style="text-align:center;margin-top:10px;min-height:16px;color:${colTipo};font-weight:600">${_cAnno}: ${fmtEUR(totaleAnno)}</div>
    </div>

    ${sottoVoci.length && livello !== 'movimenti' ? `
      <div class="section-lbl"><span>${livello === 'cat' ? 'Dettaglio' : 'Sottocategorie'} ${_cAnno}</span></div>
      ${sottoVoci.map(s => `
        <div class="catrow">
          <div class="icon" data-drill="${escapeHtml(s.nome)}">${iconaMacro(_cMacro)}</div>
          <div class="body" data-drill="${escapeHtml(s.nome)}">
            <div class="row1"><span class="name">${escapeHtml(s.nome)}</span><span class="amt num">${fmtEUR(s.tot)}</span></div>
            <div class="bar"><span style="width:${Math.max(1.5, s.tot / maxSotto * 100)}%"></span></div>
          </div>
          <div class="chev">›</div>
        </div>`).join('')}` : ''}

    <div class="u-mt-18"><button class="btn btn-secondary" id="vedi-mov">Vedi i movimenti di ${escapeHtml(_cSub || _cCat || _cMacro)} nel ${_cAnno}</button></div>
  `;

  // navigazione anni con le frecce
  const cap = body.querySelector('#ca-prev'), can = body.querySelector('#ca-next');
  const ancora = { macro: _cMacro, cat: _cCat, sub: _cSub };   // conserva il drill nei re-render
  if (cap && prevAnno) cap.addEventListener('click', () => { _cAnno = prevAnno; renderAnalisi(root, ancora); });
  if (can && nextAnno) can.addEventListener('click', () => { _cAnno = nextAnno; renderAnalisi(root, ancora); });

  // percorso nella card: TAP per risalire di livello; SWIPE destro fa lo stesso
  body.querySelector('#card-crumb').addEventListener('click', suDiLivello);
  abilitaSwipeIndietro(body, suDiLivello);
  // tocco barra anno -> seleziona quell'anno
  body.querySelectorAll('[data-anno-bar]').forEach(el => el.addEventListener('click', () => { _cAnno = el.dataset.annoBar; renderAnalisi(root, ancora); }));
  // drill nelle sotto-voci: naviga via hash (cronologia + swipe-back iOS)
  body.querySelectorAll('[data-drill]').forEach(el => el.addEventListener('click', () => {
    const raw = el.dataset.drill;
    const isSenza = raw === '(senza)';
    const v = isSenza ? '' : raw;
    if (livello === 'cat') location.hash = buildHash('analisi', { macro: _cMacro, cat: v });
    else if (livello === 'sub') {
      // ultimo livello: vai alla RICERCA filtrata (così puoi modificare le spese)
      navigate('ricerca', {
        tipo: _cTipo, macro: _cMacro, cat: _cCat,
        sub: isSenza ? '__vuota__' : v,
        da: _cAnno + '-01-01', a: _cAnno + '-12-31',
      });
    }
  }));
  // vedi movimenti dell'anno selezionato -> apre la RICERCA filtrata (così puoi modificare da lì)
  body.querySelector('#vedi-mov').addEventListener('click', () => navigate('ricerca', {
    tipo: _cTipo, macro: _cMacro, cat: _cCat || '', sub: _cSub || '',
    da: _cAnno + '-01-01', a: _cAnno + '-12-31',
  }));
};

// "19 dic": l'anno in corso si confronta con lo stesso tratto dell'anno prima
const _giornoOggi = () => { const o = todayISO(); return `${Number(o.slice(8))} ${nomeMese(Number(o.slice(5, 7)) - 1).slice(0, 3).toLowerCase()}`; };

// ---- VISTA: un anno, tutte le categorie ----
const _renderAnno = (body, root) => {
  // gli anni futuri (movimenti gia' datati, es. prenotazioni) non sono anni da analizzare
  const annoOggi = String(new Date().getFullYear());
  const dati = spesePerAnno().filter(d => d.anno <= annoOggi);
  if (!dati.length) { body.innerHTML = '<div class="empty">Nessun dato</div>'; return; }
  const anniDisp = dati.map(d => d.anno);
  if (!anniDisp.includes(_annoSel)) _annoSel = anniDisp[anniDisp.length - 1];
  const idx = anniDisp.indexOf(_annoSel);
  const prev = idx > 0 ? anniDisp[idx - 1] : null;
  const next = idx < anniDisp.length - 1 ? anniDisp[idx + 1] : null;
  const max = Math.max(...dati.map(d => d.totale));

  const movAnno = state.movimenti.filter(m => m.data.startsWith(_annoSel));
  const speseAnno = soloSpese(movAnno);
  const totAnno = speseAnno.reduce((s, m) => s + m.imp, 0);
  const unaTantum = speseAnno.filter(eUnaTantum).reduce((s, m) => s + m.imp, 0);
  const righe = aggregaPerLivello(movAnno, 'macro');
  const maxCat = righe.length ? righe[0].totale : 1;
  const isCorrente = _annoSel === annoOggi;
  const mesiTrascorsi = isCorrente ? (new Date().getMonth() + 1) : 12;

  // spesa che sale = peggio; anni senza un confronto onesto (il primo, a meta') = niente %
  const delta = (c, cls = '') => (c.pct == null ? '' : `<div class="delta ${c.pct > 0 ? 'worse' : c.pct < 0 ? 'better' : 'u-c-txtm3'} num ${cls}">${c.pct > 0 ? '+' : ''}${c.pct}%${cls ? '' : ` vs ${c.prima}`}</div>`);
  const confTot = confrontoAnnoPrima(m => m.tipo === 'spesa', _annoSel);

  body.innerHTML = `
    <div class="month-nav">
      <button class="arr" id="y-prev" ${prev ? '' : 'disabled'}>‹</button>
      <div class="m">${_annoSel}</div>
      <button class="arr" id="y-next" ${next ? '' : 'disabled'}>›</button>
    </div>
    <div class="triple">
      <div class="cell"><div class="lbl">${isCorrente ? `Al ${_giornoOggi()}` : `Spese ${_annoSel}`}</div><div class="val sa num">${fmtEUR0(totAnno)}</div>${delta(confTot)}</div>
      <div class="cell"><div class="lbl">Media/mese</div><div class="val sa num">${fmtEUR0(totAnno / mesiTrascorsi)}</div></div>
      <div class="cell${unaTantum ? ' u-cur-pointer" data-href="' + buildHash('una-tantum', { anno: _annoSel }) : ''}"><div class="lbl">Una tantum</div><div class="val sa num">${unaTantum ? fmtEUR0(unaTantum) : '—'}</div></div>
    </div>
    <div class="yearchart"><div class="yc-bars">${dati.map(d => `
      <div class="yb ${d.anno === _annoSel ? 'on' : ''}" data-anno="${d.anno}"><div class="col" style="height:${Math.max(1.5, d.totale / max * 100)}%"></div><span>'${d.anno.slice(2)}</span></div>`).join('')}</div></div>
    <div class="section-lbl"><span>Categorie ${_annoSel}</span></div>
    ${righe.map(r => `
      <div class="catrow">
        <div class="icon" data-href="${buildHash('movimenti', { macro: r.chiave, periodo: 'anno', mese: _annoSel + '-01' })}">${iconaMacro(r.chiave)}</div>
        <div class="body" data-href="${buildHash('drill', { macro: r.chiave, periodo: 'anno', mese: _annoSel + '-01' })}">
          <div class="row1"><span class="name">${escapeHtml(r.chiave)}</span><span class="amt num">${fmtEUR(r.totale)}</span></div>
          <div class="row2"><div class="bar"><span style="width:${Math.max(1.5, r.totale / maxCat * 100)}%"></span></div>${delta(confrontoAnnoPrima(m => m.tipo === 'spesa' && m.macro === r.chiave, _annoSel), 'cdelta')}</div>
        </div>
        <div class="chev" data-href="${buildHash('drill', { macro: r.chiave, periodo: 'anno', mese: _annoSel + '-01' })}">›</div>
      </div>`).join('')}
  `;
  const p = body.querySelector('#y-prev'), n = body.querySelector('#y-next');
  if (p && prev) p.addEventListener('click', () => { _annoSel = prev; renderAnalisi(root); });
  if (n && next) n.addEventListener('click', () => { _annoSel = next; renderAnalisi(root); });
  body.querySelectorAll('[data-anno]').forEach(el => el.addEventListener('click', () => { _annoSel = el.dataset.anno; renderAnalisi(root); }));
  body.querySelectorAll('[data-href]').forEach(el => el.addEventListener('click', (e) => { e.stopPropagation(); location.hash = el.dataset.href; }));
};

// ---- VISTA: tag ----
// "ago 2026", "giu–ago 2026", "2024–2026"
const _mese3 = (d) => nomeMese(Number(d.slice(5, 7)) - 1).slice(0, 3).toLowerCase();
const _periodo = (da, a) => (da.slice(0, 4) !== a.slice(0, 4) ? `${da.slice(0, 4)}–${a.slice(0, 4)}`
  : da.slice(0, 7) === a.slice(0, 7) ? `${_mese3(da)} ${da.slice(0, 4)}` : `${_mese3(da)}–${_mese3(a)} ${da.slice(0, 4)}`);

// colori delle voci dei viaggi: 4 tinte validate sul fondo scuro + grigio per "Altro"
const COLORI_VIAGGI = ['#338ced', '#e76624', '#00a888', '#d28e05'];
const _coloreVoce = (voci, v) => (v === 'Altro' ? 'var(--txt-3)' : COLORI_VIAGGI[voci.indexOf(v)] || 'var(--txt-3)');
const _viaggiHTML = (vg) => {
  const max = Math.max(...vg.viaggi.map(v => v.tot));
  return `
    <div class="section-lbl"><span>Viaggi a confronto</span></div>
    <div class="card">
      <div class="vg-legenda">${vg.voci.map(v => `<span><i style="background:${_coloreVoce(vg.voci, v)}"></i>${escapeHtml(v)}</span>`).join('')}</div>
      ${vg.viaggi.map(v => `
        <div class="vg-riga u-cur-pointer" data-tsceglie="${escapeHtml(v.nome)}" role="button">
          <div class="vg-testa"><span class="vg-nome">${escapeHtml(v.nome)}</span><b class="num">${fmtEUR0(v.tot)}</b></div>
          <div class="vg-barra" style="width:${Math.max(4, v.tot / max * 100)}%">${v.segmenti.map(x => `<span title="${escapeHtml(x.voce)}: ${fmtEUR0(x.val)}" style="flex:${x.val} 1 0;background:${_coloreVoce(vg.voci, x.voce)}"></span>`).join('')}</div>
        </div>`).join('')}
    </div>`;
};

const _renderTag = (body, root) => {
  // ANALISI PER TAG POTENZIATA: selezioni uno o PIÙ tag (incrocio in AND) e vedi
  // totale, andamento per anno, spaccato per categoria e i movimenti del set.
  // I tag attraversano le categorie: aggregano quello che le categorie separano.
  const tuttiTag = elencoTag();
  const perTag = Object.fromEntries(tuttiTag.map(t => [t.nome, t]));
  if (!tuttiTag.length) { body.innerHTML = `<div class="empty"><div class="big-ic">${UI_SVG.hashtag}</div>Nessun tag</div>`; return; }

  // rimuovi dalla selezione eventuali tag scomparsi
  for (const t of [..._tagSel]) if (!perTag[t]) _tagSel.delete(t);

  // movimenti del set: TUTTI i tag selezionati presenti (AND)
  const sel = [..._tagSel];
  const movSet = sel.length ? state.movimenti.filter(m => sel.every(t => (m.tag || []).includes(t))) : [];
  const spese = movSet.filter(m => m.tipo === 'spesa');
  const totSpese = spese.reduce((s, m) => s + m.imp, 0);

  let dettaglio = '';
  if (sel.length) {
    // per anno
    const perAnno = {};
    for (const m of spese) { const a = m.data.slice(0, 4); perAnno[a] = (perAnno[a] || 0) + m.imp; }
    const anni = Object.keys(perAnno).sort();
    const maxA = anni.length ? Math.max(...anni.map(a => perAnno[a])) : 1;
    const multiAnno = anni.length > 1;

    // anno selezionato per il grafico navigabile (default: l'ultimo)
    if (multiAnno && (!_tagAnno || !anni.includes(_tagAnno))) _tagAnno = anni[anni.length - 1];
    // con più anni il dettaglio (categorie + movimenti) segue l'anno evidenziato;
    // con un solo anno mostra tutto
    const annoAttivo = multiAnno ? _tagAnno : null;
    const speseVista = annoAttivo ? spese.filter(m => m.data.slice(0, 4) === annoAttivo) : spese;
    const movVista = annoAttivo ? movSet.filter(m => m.data.slice(0, 4) === annoAttivo) : movSet;
    const totVista = speseVista.reduce((s, m) => s + m.imp, 0);

    // per categoria (sulla vista)
    const perMacro = {};
    for (const m of speseVista) { const k = m.macro || '(senza)'; perMacro[k] = (perMacro[k] || 0) + m.imp; }
    const cats = Object.entries(perMacro).sort((a, b) => b[1] - a[1]);
    const maxC = cats.length ? cats[0][1] : 1;

    dettaglio = `
      <div class="triple">
        <div class="cell"><div class="lbl">Spese ${sel.length > 1 ? 'incrociate' : ''}${annoAttivo ? ' ' + annoAttivo : ''}</div><div class="val sa num">${fmtEUR(annoAttivo ? totVista : totSpese)}</div></div>
        <div class="cell"><div class="lbl">Movimenti</div><div class="val sa num">${annoAttivo ? movVista.length : movSet.length}</div></div>
        <div class="cell"><div class="lbl">${annoAttivo ? 'Totale ' + anni.length + ' anni' : 'Anni'}</div><div class="val sa num">${annoAttivo ? fmtEUR0(totSpese) : anni.length}</div></div>
      </div>
      ${multiAnno ? `<div class="yearchart">
        <div class="yc-bars">${anni.map(a => `
          <div class="yb ${a === _tagAnno ? 'on' : ''}" data-tag-anno="${a}" title="${a}: ${fmtEUR(perAnno[a])}">
            <div class="col" style="height:${Math.max(1.5, perAnno[a] / maxA * 100)}%"></div><span>'${a.slice(2)}</span>
          </div>`).join('')}</div>
        <div class="meta" style="text-align:center;margin-top:10px;font-weight:600;color:var(--accent)">${_tagAnno}: ${fmtEUR(perAnno[_tagAnno] || 0)}</div>
      </div>` : ''}
      <div class="section-lbl"><span>Per categoria${annoAttivo ? ' · ' + annoAttivo : ''}</span></div>
      ${cats.map(([nome, tot]) => `
        <div class="catrow"><div class="icon">${iconaMacro(nome)}</div>
          <div class="body"><div class="row1"><span class="name">${escapeHtml(nome)}</span><span class="amt num">${fmtEUR(tot)}</span></div>
          <div class="bar"><span style="width:${Math.max(1.5, tot / maxC * 100)}%"></span></div></div>
        </div>`).join('')}
      <div class="section-lbl"><span>Movimenti (${movVista.length})${annoAttivo ? ' · ' + annoAttivo : ''}</span></div>
      ${movVista.slice(0, 40).map(m => `
        <div class="mov u-cur-default"><div class="ic">${iconaMacro(m.macro || '')}</div>
          <div class="body"><div class="d1">${escapeHtml(m.desc || m.macro)}</div><div class="d2">${m.data.split('-').reverse().join('/')} · ${escapeHtml(m.macro || '')}</div></div>
          <div class="amt ${m.tipo === 'spesa' ? 'sp' : m.tipo === 'entrata' ? 'en' : 'tr'} num">${m.tipo === 'spesa' ? '−' : m.tipo === 'entrata' ? '+' : '⇄ '}${fmtEUR(m.imp)}</div>
        </div>`).join('')}
      ${movVista.length > 40 ? `<p class="meta u-ta-center">…e altri ${movVista.length - 40}</p>` : ''}`;
  }

  // senza selezione: viaggi a confronto + tutti i tag (filtrati dalla ricerca)
  let elenco = '';
  if (!sel.length) {
    const q = _norm(_tagQuery.trim());
    const visibili = q ? tuttiTag.filter(t => _norm(t.nome).includes(q)) : tuttiTag;
    const vg = q ? null : viaggiAConfronto();
    elenco = `
      ${vg && vg.viaggi.length >= 2 ? _viaggiHTML(vg) : ''}
      <div class="section-lbl"><span>Tutti i tag</span></div>
      ${visibili.length ? `<div class="card u-p-0">${visibili.map((t, i) => `
        ${i ? '<div class="divider"></div>' : ''}
        <div class="patrow u-cur-pointer" data-tsceglie="${escapeHtml(t.nome)}" role="button">
          <div class="icon u-bg-surfacem2">${UI_SVG.hashtag}</div>
          <div class="body">
            <div class="row1"><span class="name">${escapeHtml(t.nome)}</span><span class="amt num">${t.speso ? fmtEUR0(t.speso) : ''}</span></div>
            <div class="meta u-fs-12">${t.movimenti ? `${t.movimenti} mov · ${_periodo(t.primo, t.ultimo)}` : `${t.ricorrenze} ricorrenze`}</div>
          </div>
          <div class="chev">›</div>
        </div>`).join('')}</div>` : '<div class="empty">Nessun tag trovato</div>'}`;
  }

  body.innerHTML = `
    <div class="searchbar u-mt-10">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
      <input id="tag-q" placeholder="${sel.length ? 'Incrocia con un altro tag' : 'Cerca un tag'}" value="${escapeHtml(_tagQuery)}" autocomplete="off">
    </div>
    <div id="tag-sugg" class="tag-sugg"></div>
    ${sel.length ? `
      <div class="tag-sel-row">
        ${sel.map(t => `<div class="chip on" data-tsel="${escapeHtml(t)}">#${escapeHtml(t)} ✕</div>`).join('')}
        <span class="meta tag-azzera" id="tag-reset">tutti i tag</span>
      </div>
      ${sel.length === 1 ? `<div class="btn-row u-mb-12">
        <button class="btn btn-secondary" id="tag-gestisci">Rinomina o elimina</button>
      </div>` : ''}` : ''}
    ${dettaglio}
    ${elenco}
  `;

  body.querySelectorAll('[data-tsceglie]').forEach(el => el.addEventListener('click', () => {
    const t = perTag[el.dataset.tsceglie];
    if (!t) return;
    // un tag usato solo dalle ricorrenze non ha movimenti da analizzare: si gestisce
    if (!t.movimenti) { apriGestioneTag(t, () => renderAnalisi(root)); return; }
    _tagSel = new Set([t.nome]); _tagQuery = ''; _tagAnno = ''; renderAnalisi(root);
    window.scrollTo(0, 0);
  }));
  const gest = body.querySelector('#tag-gestisci');
  if (gest) gest.addEventListener('click', () => apriGestioneTag(perTag[sel[0]], () => { _tagSel.clear(); renderAnalisi(root); }));

  const inp = body.querySelector('#tag-q');
  const suggBox = body.querySelector('#tag-sugg');
  const mostraSugg = () => {
    const q = _norm(inp.value.trim());
    if (!q || !_tagSel.size) { suggBox.innerHTML = ''; return; }
    const cand = tuttiTag.filter(t => t.movimenti && !_tagSel.has(t.nome) && _norm(t.nome).includes(q)).slice(0, 8);
    suggBox.innerHTML = cand.length
      ? cand.map(t => `<div class="tag-sugg-item" data-add="${escapeHtml(t.nome)}"><span>#${escapeHtml(t.nome)}</span><span class="meta">${t.movimenti} mov</span></div>`).join('')
      : '<div class="tag-sugg-item meta u-cur-default">Nessun tag trovato</div>';
    suggBox.querySelectorAll('[data-add]').forEach(el => el.addEventListener('click', () => {
      _tagSel.add(el.dataset.add); _tagQuery = ''; renderAnalisi(root);
    }));
  };
  inp.addEventListener('input', () => {
    _tagQuery = inp.value;
    if (_tagSel.size) { mostraSugg(); return; }
    // senza selezione la ricerca filtra l'elenco: si ridisegna tenendo il cursore
    renderAnalisi(root);
    const i = root.querySelector('#tag-q');
    if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  });
  mostraSugg();

  body.querySelectorAll('[data-tsel]').forEach(el => el.addEventListener('click', () => {
    _tagSel.delete(el.dataset.tsel); renderAnalisi(root);
  }));
  // barre anno cliccabili: seleziona l'anno, il dettaglio sotto lo segue
  body.querySelectorAll('[data-tag-anno]').forEach(el => el.addEventListener('click', () => {
    _tagAnno = el.dataset.tagAnno; renderAnalisi(root);
  }));
  const tr = body.querySelector('#tag-reset');
  if (tr) tr.addEventListener('click', () => { _tagSel.clear(); _tagQuery = ''; renderAnalisi(root); });
};

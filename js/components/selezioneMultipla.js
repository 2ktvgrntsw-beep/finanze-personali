// selezioneMultipla.js — Selezione multipla di operazioni + modifica massiva.
// Modulo CONDIVISO: usato da ricerca, elenco movimenti e (via navigazione) analisi.
// Prima questa logica viveva solo dentro ricerca.js; estrarla evita di duplicarla
// su ogni elenco e garantisce che il comportamento sia identico ovunque.
//
// Uso in un componente con una lista di movimenti:
//   const sel = creaSelezione(() => rerenderDellaLista());
//   ... nel render di ogni riga: aggiungi classe/checkbox se sel.attiva()
//   ... long-press su una riga -> sel.avvia(id); tap in modo selezione -> sel.toggle(id)
//   ... toolbar: sel.toolbarHTML(totaleVisibili)
//   ... bind pulsanti toolbar: sel.bindToolbar(root, idsVisibili)

import { state } from '../core/store.js';
import { escapeHtml, toast, conta, fmtEUR } from '../core/utils.js';
import { apriSheet, apriElenco, apriSelettoreCategoria, conferma } from './shared.js';
import { modificaBulk, riepilogoSelezione, deleteMovimento } from '../services/movimentiService.js';
import { suggerisciTag } from '../services/suggerimentiService.js';
import { normalizzaTag, eTagUnaTantum } from '../services/tagService.js';
import { safeWrite } from '../core/db.js';
import { UI_SVG } from '../core/icons.js';

// Crea un controller di selezione. `onChange` viene chiamato quando serve
// ri-renderizzare la lista (dopo un toggle, un avvio/uscita selezione, o una modifica).
export const creaSelezione = (onChange) => {
  let attiva = false;
  const scelti = new Set();
  let spazio = 0;
  // entrando e uscendo dalla selezione cambia cio' che sta sopra alla lista: la riga toccata
  // resta sotto al dito, altrimenti il tocco dopo finisce su un'altra
  const ridisegnaFermo = async (id) => {
    const y = () => [...document.querySelectorAll('[data-mov]')].find(e => e.dataset.mov === id)?.getBoundingClientRect().top;
    const prima = y();
    await onChange();
    const dopo = y();
    if (prima === undefined || dopo === undefined || Math.abs(dopo - prima) < 1) return;
    window.scrollBy(0, dopo - prima);
    // in cima alla pagina non si puo' scorrere oltre: il resto diventa spazio sotto alla barra
    const resto = prima - y(), barra = document.querySelector('.sel-toolbar');
    if (barra && resto >= 1) { spazio = resto; barra.style.marginBottom = `${10 + spazio}px`; }
  };

  const api = {
    attiva: () => attiva,
    ha: (id) => scelti.has(id),
    size: () => scelti.size,
    ids: () => Array.from(scelti),

    // Da chiamare a OGNI render della pagina ospite: la callback cattura elementi
    // del DOM corrente, e senza ri-aggancio il controller (creato una sola volta)
    // continuerebbe a ridisegnare il DOM della prima visita, ormai staccato.
    setOnChange(fn) { onChange = fn; },

    // avvia la modalità selezione con un primo elemento (da long-press)
    avvia(id) {
      attiva = true; spazio = 0;
      if (id) scelti.add(id);
      ridisegnaFermo(id);
    },
    // aggiunge/toglie un elemento (tap quando la modalità è attiva)
    toggle(id) {
      if (scelti.has(id)) scelti.delete(id); else scelti.add(id);
      if (scelti.size === 0) attiva = false;   // svuotata: esco dalla modalità
      ridisegnaFermo(id);
    },
    esci() { attiva = false; scelti.clear(); onChange(); },
    esciSilenzioso() { attiva = false; scelti.clear(); },   // reset senza ri-render (all'ingresso pagina)
    selezionaTutti(ids) {
      if (ids.every(id => scelti.has(id))) scelti.clear();   // già tutti -> deseleziona
      else ids.forEach(id => scelti.add(id));
      onChange();
    },

    // barra in cima alla lista quando la modalità è attiva
    toolbarHTML() {
      return `<div class="sel-toolbar"${spazio ? ` style="margin-bottom:${10 + spazio}px"` : ''}>
        <button class="sel-esci" id="sel-esci" aria-label="Annulla selezione">${UI_SVG.x || '✕'}</button>
        <span class="sel-count">${conta(scelti.size, 'selezionato', 'selezionati')}</span>
        <div class="sel-actions">
          <button class="sel-tutti" id="sel-tutti">Tutti</button>
          <button class="sel-modifica" id="sel-modifica" ${scelti.size ? '' : 'disabled'}>Modifica</button>
        </div>
      </div>`;
    },

    // collega i pulsanti della toolbar. `idsVisibili` = tutti gli id attualmente in lista.
    bindToolbar(root, idsVisibili) {
      const esci = root.querySelector('#sel-esci');
      if (esci) esci.addEventListener('click', () => api.esci());
      const tutti = root.querySelector('#sel-tutti');
      if (tutti) tutti.addEventListener('click', () => api.selezionaTutti(idsVisibili));
      const mod = root.querySelector('#sel-modifica');
      if (mod) mod.addEventListener('click', () => {
        if (!scelti.size) { toast('Seleziona almeno un\'operazione'); return; }
        _apriModificaMassiva(api, onChange);
      });
    },
  };
  return api;
};

// La scheda della selezione (4.7): ogni riga dice il valore di adesso. Si resta qui dopo ogni
// modifica, per farne piu' d'una sulle stesse operazioni; chiudendo si esce dalla selezione
// se qualcosa e' cambiato, altrimenti la selezione resta.
const TIPI = [['spesa', 'Spesa'], ['entrata', 'Entrata'], ['trasferimento', 'Trasferimento']];

const _apriModificaMassiva = (sel, ridisegna) => {
  const ids = sel.ids(), qui = location.hash;
  let cambiato = false;
  apriSheet(conta(ids.length, 'operazione', 'operazioni'), '', (body, chiudi) => {
    const applica = async (patch, cosa) => {
      let k = 0;
      if (!(await safeWrite(async () => { k = await modificaBulk(ids, patch); }, 'Modifica non salvata'))) return disegna();
      if (k) { cambiato = true; ridisegna(); }
      // andata bene: lo dice gia' il valore nuovo sulla riga. Si avvisa solo se qualcuna e' rimasta fuori
      if (k < ids.length) toast(k ? `${cosa}: ${k} su ${ids.length}` : 'Non si può su queste operazioni');
      disegna();
    };
    const disegna = () => {
      const r = riepilogoSelezione(ids), t = r.totali;
      const val = (c, vuoto, diversi) => (c.valore === null ? `${c.diversi} ${diversi}` : c.valore || vuoto);
      const riga = (id, icona, nome, valore) => `<button type="button" class="menu-riga" id="${id}">${icona}<span class="mt">${nome}</span><span class="mc mm-val">${escapeHtml(valore)}</span><span class="chev">›</span></button>`;
      const comuni = Object.keys(r.tag).filter(k => r.tag[k] === r.n), nTag = Object.keys(r.tag).length;
      const somme = [t.spese && `<span class="sp">−${fmtEUR(t.spese)}</span>`, t.entrate && `<span class="en">+${fmtEUR(t.entrate)}</span>`, t.investito && `<span class="tr">⇄ ${fmtEUR(t.investito)}</span>`].filter(Boolean);
      body.innerHTML = `<div class="mm-somme num">${somme.join('')}</div>
        <div class="card menu">
          ${riga('mm-cat', UI_SVG.tag, 'Categoria', val(r.categoria, 'nessuna', 'diverse'))}
          ${riga('mm-desc', UI_SVG.descrizione, 'Descrizione', val(r.desc, 'nessuna', 'diverse'))}
          ${riga('mm-conto', UI_SVG.conto, 'Conto', val(r.conto, 'nessuno', 'diversi'))}
          ${riga('mm-tipo', UI_SVG.ripeti, 'Tipo', r.tipo.valore ? TIPI.find(x => x[0] === r.tipo.valore)?.[1] || '' : `${r.tipo.diversi} diversi`)}
          ${riga('mm-tag', UI_SVG.hashtag, 'Tag', nTag && comuni.length === nTag ? comuni.join(', ') : nTag ? `${nTag} diversi` : 'nessuno')}
          ${r.segnabili ? `<label class="menu-riga">${UI_SVG.unaTantum}<span class="mt">Una tantum</span>${r.unaTantum && r.unaTantum < r.segnabili ? `<span class="mc num">${r.unaTantum} su ${r.segnabili}</span>` : ''}<input type="checkbox" class="sw" id="mm-ut" ${r.unaTantum === r.segnabili ? 'checked' : ''}></label>` : ''}
        </div>
        <div class="card menu"><button type="button" class="menu-riga pericolo" id="mm-del"><span class="mt">Elimina ${conta(ids.length, 'operazione', 'operazioni')}</span></button></div>
        ${cambiato ? '<button class="btn btn-primary" id="mm-fatto">Fatto</button>' : ''}`;
      const su = (id, fn) => body.querySelector(id)?.addEventListener('click', fn);
      const conti = (tranne) => state.conti.filter(c => c.attivo !== false && !tranne(c)).map(c => [c.nome, c.nome]);

      su('#mm-cat', () => apriSelettoreCategoria(({ macro, cat, sub }) => applica({ macro, cat, sub }, 'Categoria aggiornata'), r.comune));
      su('#mm-conto', () => apriElenco('Conto', conti(() => false), r.conto.valore, conto => applica({ conto }, 'Conto aggiornato')));
      su('#mm-desc', () => _scrivi('Descrizione', r.desc.valore || '', desc => applica({ desc }, 'Descrizione aggiornata')));
      su('#mm-tag', () => _scegliTag(r, (nome, tutti) => applica(tutti ? { tagRemove: nome } : { tagAdd: nome }, tutti ? 'Tag tolto' : 'Tag aggiunto')));
      su('#mm-tipo', () => apriElenco('Tipo', TIPI, r.tipo.valore, (tipo) => {
        if (tipo === r.tipo.valore) return;
        if (tipo !== 'trasferimento') { applica({ tipo }, 'Tipo aggiornato'); return; }
        // un trasferimento ha due conti: senza il secondo i soldi sparirebbero dal patrimonio.
        // Verso un investimento serve lo strumento: si registra dal singolo movimento.
        const titolo = r.tipo.valore === 'spesa' ? 'A quale conto' : r.tipo.valore === 'entrata' ? 'Da quale conto' : 'Con quale altro conto';
        apriElenco(titolo, conti(c => c.tipo === 'investimenti' || c.nome === r.conto.valore), '', altroConto => applica({ tipo, altroConto }, 'Tipo aggiornato'));
      }));
      body.querySelector('#mm-ut')?.addEventListener('change', (e) => applica({ unaTantum: e.target.checked }, e.target.checked ? 'Segnate una tantum' : 'Una tantum tolta'));
      su('#mm-fatto', chiudi);
      su('#mm-del', async () => {
        if (!(await conferma(`Eliminare ${conta(ids.length, 'operazione', 'operazioni')}? L'azione non è reversibile.`, { danger: true, ok: ids.length === 1 ? 'Elimina' : 'Elimina tutte' }))) return;
        const ok = await safeWrite(async () => { for (const id of ids) await deleteMovimento(id); }, 'Eliminazione non riuscita');
        cambiato = true;
        if (ok) toast(conta(ids.length, 'operazione eliminata', 'operazioni eliminate'));
        chiudi();
      });
    };
    disegna();
  }, () => {
    if (location.hash !== qui) sel.esciSilenzioso();   // si e' gia' su un'altra pagina: non ridisegnarla
    else if (cambiato) sel.esci();
  });
};

const _scrivi = (titolo, valore, onOk) => apriSheet(titolo, `<input id="mm-testo" class="sheet-input" aria-label="${titolo}" value="${escapeHtml(valore)}" autocomplete="off"><button class="btn btn-primary u-mt-10" id="mm-ok">Applica</button>`, (body, chiudi) => {
  body.querySelector('#mm-ok').addEventListener('click', () => {
    const v = body.querySelector('#mm-testo').value.trim();
    if (!v) return;
    chiudi(); onOk(v);
  });
});

// i tag: accesi quelli su tutte le operazioni (un tocco li toglie), con "2/3" quelli su alcune
const _scegliTag = (r, onScelta) => apriSheet('Tag', `<input id="mm-testo" class="sheet-input" placeholder="Nuovo tag" aria-label="Nuovo tag" autocomplete="off">
  <div class="chip-row u-fwr-wrap" id="mm-chips"></div><button class="btn btn-primary u-mt-16" id="mm-ok">Aggiungi</button>`, (body, chiudi) => {
  const inp = body.querySelector('#mm-testo');
  const chips = () => {
    const q = inp.value.trim().toLowerCase();
    const nomi = [...new Set([...Object.keys(r.tag).filter(t => t.toLowerCase().includes(q)), ...suggerisciTag(inp.value, 20)])].filter(t => !eTagUnaTantum(t));
    body.querySelector('#mm-chips').innerHTML = nomi.map(t => `<button type="button" class="chip ${r.tag[t] === r.n ? 'on' : ''}" data-tag="${escapeHtml(t)}">${escapeHtml(t)}${r.tag[t] && r.tag[t] < r.n ? ` ${r.tag[t]}/${r.n}` : ''}</button>`).join('');
    body.querySelectorAll('[data-tag]').forEach(b => b.addEventListener('click', () => { chiudi(); onScelta(b.dataset.tag, r.tag[b.dataset.tag] === r.n); }));
  };
  inp.addEventListener('input', chips);
  body.querySelector('#mm-ok').addEventListener('click', () => {
    const v = normalizzaTag(inp.value);
    if (!v) return;
    chiudi(); onScelta(v, false);
  });
  chips();
});

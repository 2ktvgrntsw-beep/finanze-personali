// categorie.js — Gestione delle categorie (rifatta nella 3.95). Due pagine:
//  - `#/categorie`: la stessa griglia di icone di quando si aggiunge una spesa, piu' "Nuova";
//  - `#/categorie?macro=…`: le sue categorie, ognuna col bisogno/desiderio e le
//    sottocategorie sempre in vista. Toccando un nome si apre UNA scheda (nome, bisogno o
//    desiderio, elimina); "+" aggiunge nel punto in cui si trova.
// Le modifiche si propagano a movimenti, ricorrenze, rate e panieri (categorieService).

import { iconaCategoria, iconaScelta, chiaveIcona, impostaIcona } from '../services/iconeService.js';
import { escapeHtml, conta, toast } from '../core/utils.js';
import {
  listaMacro, categorieDi, sottocategorieDi, saveCategoria,
  contaMovimentiNodo, rinominaNodo, eliminaNodo, nomeEsistente,
} from '../services/categorieService.js';
import { navigate, indietro } from '../core/router.js';
import { apriSheet, apriSelettoreCategoria, conferma, grigliaCategorieHTML } from './shared.js';
import { UI_SVG } from '../core/icons.js';
import { CATALOGO_ICONE, disegnoIcona, proponiIcona } from '../core/iconeCategorie.js';
import { safeWrite } from '../core/db.js';
import { macroDiSpesa, naturaCategoria, eccezioneSub, impostaNaturaCategoria, impostaEccezioneSub } from '../services/naturaService.js';
import { MACRO_INVESTIMENTI } from '../services/strumentiService.js';

const NATURA = { B: 'Bisogno', D: 'Desiderio' };
const LIVELLO = { macro: 'gruppo', cat: 'categoria', sub: 'sottocategoria' };
const _naturaHTML = (v) => `<span class="natura ${v || 'manca'}">${NATURA[v] || 'Da classificare'}</span>`;

export const renderCategorie = async (root, params = {}) => {
  if (params.macro && listaMacro().includes(params.macro)) return _renderMacro(root, params.macro);
  document.getElementById('view-title').textContent = 'Categorie';
  root.innerHTML = grigliaCategorieHTML(listaMacro(), m => `data-macro="${escapeHtml(m)}" role="button"`,
    { coda: `<div class="cat-cell nuova" id="nuova" role="button"><div class="ci">${UI_SVG.piu}</div><span>Nuova</span></div>` });
  root.querySelectorAll('[data-macro]').forEach(el => el.addEventListener('click', () => navigate('categorie', { macro: el.dataset.macro })));
  root.querySelector('#nuova').addEventListener('click', () => _scheda({ livello: 'macro' }, (nome) => navigate('categorie', { macro: nome })));
};

const _renderMacro = (root, macro) => {
  document.getElementById('view-title').textContent = macro;
  // Investimenti: sola lettura. Rispecchia gli strumenti (tipologia › nome) e si
  // gestisce dalla pagina Investimenti: modificarlo qui verrebbe annullato al riavvio.
  const inv = macro === MACRO_INVESTIMENTI, spesa = macroDiSpesa(macro);
  const cats = categorieDi(macro);
  const nMov = contaMovimentiNodo(macro);
  const rerender = () => _renderMacro(root, macro);

  root.innerHTML = `
    <div class="card catg-testa">
      <div class="catg-ic">${iconaCategoria(macro)}</div>
      <div class="catg-tx"><b>${escapeHtml(macro)}</b><span class="meta">${conta(cats.length, 'categoria', 'categorie')} · ${conta(nMov, 'movimento', 'movimenti')}</span></div>
      ${inv ? '' : `<button class="catg-mod" id="mod-macro">Modifica</button>`}
    </div>
    ${cats.map((cat, i) => {
      const n = contaMovimentiNodo(macro, cat);
      return `<div class="card catg" data-i="${i}">
        <div class="catg-riga" ${inv ? '' : 'data-cat role="button"'}>
          <div class="catg-ic">${iconaCategoria(macro, cat)}</div>
          <div class="catg-tx"><b>${escapeHtml(cat)}</b><span class="meta">${conta(n, 'movimento', 'movimenti')}</span></div>
          ${spesa ? _naturaHTML(naturaCategoria(macro, cat)) : ''}
          ${inv ? '' : '<span class="catg-chev">›</span>'}
        </div>
        <div class="catg-subs">
          ${sottocategorieDi(macro, cat).map(s => {
        const ecc = spesa && eccezioneSub(macro, cat, s);
        return `<button class="catg-sub" data-sub="${escapeHtml(s)}" ${inv ? 'disabled' : ''}>${iconaCategoria(macro, cat, s)}${escapeHtml(s)}${ecc ? ` ${_naturaHTML(ecc)}` : ''}</button>`;
      }).join('')}
          ${inv ? '' : `<button class="catg-sub nuova" data-piu-sub>+ Sottocategoria</button>`}
        </div>
      </div>`;
    }).join('') || '<div class="empty">Nessuna categoria</div>'}
    ${inv ? '<button class="btn btn-secondary" data-vai-investimenti>Gestisci dagli Investimenti</button>'
    : '<button class="btn btn-primary u-mt-8" id="piu-cat">+ Categoria</button>'}
  `;

  if (inv) { root.querySelector('[data-vai-investimenti]').addEventListener('click', () => navigate('investimenti')); return; }
  root.querySelector('#mod-macro').addEventListener('click', () => _scheda({ livello: 'macro', macro, nome: macro }, () => indietro()));
  root.querySelector('#piu-cat').addEventListener('click', () => _scheda({ livello: 'cat', macro }, rerender));
  root.querySelectorAll('.catg[data-i]').forEach(el => {
    const cat = cats[Number(el.dataset.i)];
    el.querySelector('[data-cat]').addEventListener('click', () => _scheda({ livello: 'cat', macro, cat, nome: cat }, rerender));
    el.querySelector('[data-piu-sub]').addEventListener('click', () => _scheda({ livello: 'sub', macro, cat }, rerender));
    el.querySelectorAll('[data-sub]').forEach(b => b.addEventListener('click', () =>
      _scheda({ livello: 'sub', macro, cat, sub: b.dataset.sub, nome: b.dataset.sub }, rerender)));
  });
};

// UNA scheda per tutto: senza `nome` aggiunge, con `nome` modifica. `dopo(nome)` a cose fatte.
const _scheda = ({ livello, macro = '', cat = '', sub = '', nome = '' }, dopo) => {
  const nuovo = !nome;
  const nMov = nuovo ? 0 : contaMovimentiNodo(macro, cat, sub);
  // bisogno/desiderio: di una categoria sempre, di una sottocategoria solo se diverso dalla sua
  const conNatura = livello !== 'macro' && macroDiSpesa(macro) && (livello === 'cat' || !!naturaCategoria(macro, cat));
  const prima = !conNatura || nuovo ? '' : (livello === 'cat' ? naturaCategoria(macro, cat) : eccezioneSub(macro, cat, sub)) || '';
  let natura = prima;
  // icona: '' = automatica (proposta dal nome); si puo' scegliere dal catalogo
  const iconaPrima = nuovo ? '' : iconaScelta(macro, cat, sub) || '';
  let icona = iconaPrima;
  // quella che si vedrebbe col nome scritto finora
  const vista = (scritto) => {
    const k = icona || (livello === 'macro' ? null : proponiIcona(scritto) || (livello === 'sub' ? chiaveIcona(macro, cat) : 'altro'));
    return k ? disegnoIcona(k) : iconaCategoria(scritto);
  };
  const scelte = [...(livello === 'sub' ? [['', 'Come categoria']] : []), ['B', 'Bisogno'], ['D', 'Desiderio']];

  apriSheet(nuovo ? `${livello === 'macro' ? 'Nuovo' : 'Nuova'} ${LIVELLO[livello]}` : nome, `
    <p class="meta u-mb-12">${nuovo ? escapeHtml([macro, cat].filter(Boolean).join(' › ')) : conta(nMov, 'movimento', 'movimenti')}</p>
    <div class="fld">
      <label class="meta" for="g-nome">Nome</label>
      <input id="g-nome" class="sheet-input" autocomplete="off" value="${escapeHtml(nome)}">
      <button type="button" class="catg-icona" id="g-icona" aria-expanded="false"><span class="catg-ic" id="g-vista">${vista(nome)}</span>Cambia icona</button>
      <div class="catg-scelta" id="g-scelta" hidden>
        <button type="button" data-icona="" class="auto ${icona ? '' : 'on'}">Automatica</button>
        ${CATALOGO_ICONE.map(([k, t]) => `<button type="button" data-icona="${k}" class="${k === icona ? 'on' : ''}" aria-label="${t}">${disegnoIcona(k)}</button>`).join('')}
      </div>
      ${conNatura ? `<div class="seg-tab">${scelte.map(([v, t]) => `<button type="button" data-nat="${v}" class="${v === natura && (v || livello === 'sub') ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
    </div>
    <button class="btn btn-primary" id="g-ok">${nuovo ? 'Aggiungi' : 'Salva'}</button>
    ${nuovo ? '' : '<button class="btn btn-danger u-mt-8" id="g-elimina">Elimina</button>'}
  `, (body, chiudi) => {
    body.querySelectorAll('[data-nat]').forEach(b => b.addEventListener('click', () => {
      natura = b.dataset.nat;
      body.querySelectorAll('[data-nat]').forEach(x => x.classList.toggle('on', x === b));
    }));
    const campo = body.querySelector('#g-nome'), scelta = body.querySelector('#g-scelta');
    const ridisegna = () => { body.querySelector('#g-vista').innerHTML = vista(campo.value.trim()); };
    campo.addEventListener('input', ridisegna);
    body.querySelector('#g-icona').addEventListener('click', (e) => {
      scelta.hidden = !scelta.hidden;
      e.currentTarget.setAttribute('aria-expanded', String(!scelta.hidden));
    });
    scelta.querySelectorAll('[data-icona]').forEach(b => b.addEventListener('click', () => {
      icona = b.dataset.icona;
      scelta.querySelectorAll('[data-icona]').forEach(x => x.classList.toggle('on', x === b));
      ridisegna();
    }));
    body.querySelector('#g-ok').addEventListener('click', async () => {
      const scritto = body.querySelector('#g-nome').value.trim();
      if (!scritto) { toast('Scrivi un nome'); return; }
      if (/[›|]/.test(scritto)) { toast('Il nome non può contenere › o |'); return; }
      if (conNatura && livello === 'cat' && !natura) { toast('Scegli bisogno o desiderio'); return; }
      const uguale = nomeEsistente(livello, macro, cat, scritto);
      const altro = uguale && uguale !== nome && uguale.toLowerCase() !== nome.toLowerCase() ? uguale : null;
      if (livello === 'macro' && (altro === MACRO_INVESTIMENTI || scritto.toLowerCase() === MACRO_INVESTIMENTI.toLowerCase())) { toast('Gli investimenti si gestiscono da Investimenti'); return; }
      if (nuovo && altro) { toast(`"${altro}" c'è già`); return; }
      const finale = altro || scritto;
      if (altro && !(await conferma(`"${altro}" c'è già. Unire le due?`, { ok: 'Unisci', danger: true }))) return;
      const ok = await safeWrite(async () => {
        if (nuovo) await saveCategoria({ macro: macro || finale, cat: livello === 'cat' ? finale : cat, sub: livello === 'sub' ? finale : '' });
        // prima la natura sul nome vecchio: la rinomina se la porta dietro
        if (conNatura && natura !== prima) {
          if (livello === 'cat') await impostaNaturaCategoria(macro, nuovo ? finale : cat, natura);
          else await impostaEccezioneSub(macro, cat, nuovo ? finale : sub, natura || null);
        }
        // anche l'icona sul nome vecchio, per lo stesso motivo
        if (icona !== iconaPrima) {
          const n = nuovo ? finale : nome;
          await impostaIcona(macro || n, livello === 'cat' ? n : cat, livello === 'sub' ? n : '', icona);
        }
        if (!nuovo && finale !== nome) await rinominaNodo(livello, macro, cat, sub, finale);
      }, 'Categoria non salvata');
      if (!ok) return;
      chiudi(); toast(nuovo ? 'Aggiunta' : 'Salvata'); dopo(finale);
    });
    const el = body.querySelector('#g-elimina');
    if (el) el.addEventListener('click', () => { chiudi(); _elimina({ livello, macro, cat, sub, nome, nMov }, dopo); });
  });
};

const _elimina = async ({ livello, macro, cat, sub, nome, nMov }, dopo) => {
  const via = async (dest) => {
    let n = 0;
    const ok = await safeWrite(async () => { n = await eliminaNodo(livello, macro, cat, sub, dest); }, 'Categoria non eliminata');
    if (!ok) return;
    toast(dest ? `Eliminata · ${conta(n, 'movimento spostato', 'movimenti spostati')}` : 'Eliminata'); dopo();
  };
  if (!nMov) { if (await conferma(`Eliminare "${nome}"?`, { danger: true, ok: 'Elimina' })) await via(null); return; }
  apriSheet(`Elimina ${nome}`, `
    <p class="meta u-mb-12">La usano ${conta(nMov, 'movimento', 'movimenti')}</p>
    <button class="btn btn-primary" id="g-sposta">Sposta i movimenti in un'altra</button>
    <button class="btn btn-danger u-mt-8" id="g-lascia">Elimina, i movimenti restano così</button>
  `, (body, chiudi) => {
    body.querySelector('#g-lascia').addEventListener('click', async () => { chiudi(); await via(null); });
    body.querySelector('#g-sposta').addEventListener('click', () => {
      chiudi();
      apriSelettoreCategoria(async (sel) => {
        if (sel.macro === macro && (!cat || sel.cat === cat) && (!sub || sel.sub === sub)) { toast('È quella che stai eliminando'); return; }
        const dove = [sel.macro, sel.cat, sel.sub].filter(Boolean).join(' › ');
        if (await conferma(`Spostare ${conta(nMov, 'movimento', 'movimenti')} in "${dove}" ed eliminare "${nome}"?`, { ok: 'Sposta ed elimina', danger: true })) await via(sel);
      });
    });
  });
};

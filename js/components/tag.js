// tag.js — La scheda di gestione di un tag: rinomina/unisci ed eliminazione, propagate
// a tutti i record che lo portano (tagService). Dalla 3.72 non c'e' piu' una pagina
// "Tag" a parte: l'elenco vive in Analisi › Tag, che apre questa scheda dal dettaglio.

import { escapeHtml, fmtData, toast, conta } from '../core/utils.js';
import { safeWrite } from '../core/db.js';
import { apriSheet, conferma } from './shared.js';
import { elencoTag, rinominaTag, eliminaTag, controllaRinomina, eTagUnaTantum, normalizzaTag } from '../services/tagService.js';

const _uso = (t) => {
  const parti = [`${t.movimenti} ${t.movimenti === 1 ? 'movimento' : 'movimenti'}`];
  if (t.ricorrenze) parti.push(`${t.ricorrenze} ${t.ricorrenze === 1 ? 'ricorrenza' : 'ricorrenze'}`);
  if (t.ultimo) parti.push(`ultimo ${fmtData(t.ultimo)}`);
  return parti.join(' · ');
};

// `dopo` ridisegna chi ha aperto la scheda (Analisi › Tag) dopo una modifica
export const apriGestioneTag = (t, dopo = () => {}) => {
  const speciale = eTagUnaTantum(t.nome);
  const tot = t.movimenti + t.ricorrenze;   // record da riscrivere
  apriSheet(`#${t.nome}`, `
    <p class="meta u-mb-14">${_uso(t)}</p>
    ${speciale ? `
      <p class="meta u-mb-14">Questo tag ha un significato per l'app: Bilancio, grafico del ritmo e mese tipico lo riconoscono per nome per separare le spese e le entrate straordinarie. Per questo non si può rinominare.</p>
    ` : `
      <label class="meta" for="t-nome">Rinomina o unisci</label>
      <input id="t-nome" value="${escapeHtml(t.nome)}" class="sheet-input" autocomplete="off" list="t-esistenti">
      <datalist id="t-esistenti">${elencoTag().filter(x => x.nome !== t.nome).map(x => `<option value="${escapeHtml(x.nome)}"></option>`).join('')}</datalist>
      <button class="btn btn-primary u-mb-16" id="t-rinomina">Rinomina${tot ? ` (aggiorna ${_uso({ ...t, ultimo: '' })})` : ''}</button>
    `}
    <div class="divider" style="margin:6px 0 14px"></div>
    <button class="btn btn-danger" id="t-elimina">Elimina il tag</button>
    <p class="meta" style="font-size:11px;margin-top:6px;opacity:.8">Il tag viene tolto da tutti i movimenti e le ricorrenze. I movimenti restano.</p>
  `, (body, chiudi) => {
    const btnRin = body.querySelector('#t-rinomina');
    if (btnRin) btnRin.addEventListener('click', async () => {
      const nuovo = normalizzaTag(body.querySelector('#t-nome').value);
      const errore = controllaRinomina(t.nome, nuovo);
      if (errore) { toast(errore); return; }
      const esiste = elencoTag().some(x => x.nome === nuovo);
      if (esiste && !(await conferma(`"${nuovo}" esiste già: i due tag verranno uniti in "${nuovo}". Continuare?`, { titolo: 'Unisci tag', ok: 'Unisci' }))) return;
      if (eTagUnaTantum(nuovo) && !esiste && !(await conferma(`Con il nome "una tantum" questi movimenti (${t.movimenti}) diventano straordinari: escono dal "solito" nei grafici e dal tasso ordinario del Bilancio. Continuare?`, { ok: 'Rinomina' }))) return;
      let esito;
      const ok = await safeWrite(async () => { esito = await rinominaTag(t.nome, nuovo); }, 'Tag non rinominato');
      if (!ok) return;
      chiudi();
      toast(`${esito.unito ? 'Uniti' : 'Rinominato'} · ${conta(esito.movimenti, 'movimento', 'movimenti')}${esito.ricorrenze ? ` · ${conta(esito.ricorrenze, 'ricorrenza', 'ricorrenze')}` : ''}`);
      dopo();
    });

    body.querySelector('#t-elimina').addEventListener('click', async () => {
      const msg = speciale
        ? `Togliere "una tantum" da ${conta(t.movimenti, 'movimento', 'movimenti')}? Torneranno a contare come spese ed entrate normali nel Bilancio e nei grafici.`
        : tot ? `Togliere "${t.nome}" da ${conta(t.movimenti, 'movimento', 'movimenti')}${t.ricorrenze ? ` e ${conta(t.ricorrenze, 'ricorrenza', 'ricorrenze')}` : ''}? I movimenti restano.` : `Eliminare "${t.nome}"?`;
      if (!(await conferma(msg, { titolo: 'Elimina tag', danger: true, ok: 'Elimina' }))) return;
      let esito;
      const ok = await safeWrite(async () => { esito = await eliminaTag(t.nome); }, 'Tag non eliminato');
      if (!ok) return;
      chiudi();
      toast(`Tag eliminato${esito.movimenti ? ` da ${conta(esito.movimenti, 'movimento', 'movimenti')}` : ''}`);
      dopo();
    });
  });
};

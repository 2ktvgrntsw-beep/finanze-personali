// impostazioni.js — Impostazioni: backup/recovery Excel, bulk tag, gestione dati.

import { UI_SVG } from '../core/icons.js';
import { state, refreshAll } from '../core/store.js';
import { APP_VERSION } from '../core/version.js';
import { escapeHtml, fmtEUR, fmtDataEstesa, fmtDataEstesaAnno } from '../core/utils.js';
import { navigate } from '../core/router.js';
import { esportaBackup, importaBackup, caricaXlsx } from '../services/excelService.js';
import { registraBackupExcelFatto, giorniDaUltimoBackupExcel, esportaJSON, importaJSON, backupDaFare } from '../services/backupService.js';
import { dichiarazioni } from '../core/dichiarazioni.js';
import { applicaTagBulk, cercaMovimenti } from '../services/movimentiService.js';
import { elencoTag } from '../services/tagService.js';
import { STORE_NAMES } from '../core/db.js';
import { dbClear } from '../core/db.js';
import { apriSheet, conferma } from './shared.js';
import { toast } from '../core/utils.js';

export const renderImpostazioni = async (root) => {
  document.getElementById('view-title').textContent = 'Impostazioni';

  const nMov = state.movimenti.length;
  const nConti = state.conti.length;
  const nTag = elencoTag().length;   // anche i tag usati solo nei movimenti, non solo l'anagrafica

  const giorniBackup = await giorniDaUltimoBackupExcel();
  const statoBackup = giorniBackup === null
    ? '<small class="avviso">Mai esportato</small>'
    : backupDaFare(giorniBackup)
      ? `<small class="avviso">Ultimo ${giorniBackup} giorni fa</small>`
      : `<small>Ultimo ${giorniBackup === 0 ? 'oggi' : giorniBackup === 1 ? 'ieri' : giorniBackup + ' giorni fa'}</small>`;
  const riga = (id, icona, testo, conta = '', extra = '') =>
    `<div class="menu-riga ${extra}" id="${id}" role="button">${icona}<div class="mt">${testo}</div>${conta !== '' ? `<span class="mc num">${conta}</span>` : ''}<span class="chev">›</span></div>`;

  root.innerHTML = `
    <div class="section-lbl"><span>Backup</span></div>
    <div class="card menu">
      ${riga('export-json', UI_SVG.backup, `Backup completo${statoBackup}`, '', 'primaria')}
      ${riga('export', UI_SVG.excel, 'Esporta Excel')}
      ${riga('import-btn', UI_SVG.ripristina, 'Ripristina da backup')}
      <input type="file" id="import-file" accept=".json,.xlsx,.xls" hidden>
    </div>

    <div class="section-lbl"><span>Sezioni</span></div>
    <div class="card menu">
      ${riga('go-energia', UI_SVG.fulmine, 'Energia', state.bollette.length)}
      ${riga('go-stipendi', UI_SVG.busta, 'Stipendi', state.stipendi.length)}
      ${riga('go-fisco', UI_SVG.importo, 'Fisco', dichiarazioni().length)}
    </div>

    <div class="section-lbl"><span>Gestione</span></div>
    <div class="card menu">
      ${riga('go-conti', UI_SVG.conto, 'Conti e strumenti', nConti)}
      ${riga('go-cat', UI_SVG.tag, 'Categorie', state.categorie.length)}
      ${riga('gestisci-tag', UI_SVG.hashtag, 'Tag', nTag)}
      ${riga('bulk-tag', UI_SVG.hashtag, 'Applica tag in blocco')}
    </div>

    <div class="card menu u-mt-20">
      <div class="menu-riga pericolo" id="reset" role="button"><div class="mt">Azzera tutti i dati</div></div>
    </div>
    <p class="menu-piede num">${nMov} movimenti · versione ${APP_VERSION}</p>
  `;

  // export JSON (formato di recovery primario: nativo, senza librerie)
  root.querySelector('#export-json').addEventListener('click', async () => {
    try {
      await esportaJSON();
      await registraBackupExcelFatto();
      toast('Backup JSON esportato ✓');
    } catch (e) { console.error('Errore export JSON:', e); toast('Errore: ' + (e.message || e)); }
  });

  // export Excel (per consultazione; richiede la libreria dal CDN la prima volta online)
  root.querySelector('#export').addEventListener('click', async () => {
    try {
      try { await caricaXlsx(); } catch { toast('Libreria Excel non disponibile offline: usa il backup JSON, oppure riprova con connessione.'); return; }
      await esportaBackup();
      await registraBackupExcelFatto();
      toast('Backup Excel esportato ✓');
    } catch (e) {
      console.error('Errore export backup:', e);
      toast('Errore export: ' + (e.message || e));
    }
  });

  // import
  const fileInp = root.querySelector('#import-file');
  root.querySelector('#import-btn').addEventListener('click', () => fileInp.click());
  fileInp.addEventListener('change', async () => {
    if (!fileInp.files.length) return;
    if (!(await conferma('Il ripristino SOSTITUISCE i dati attuali con quelli presenti nel backup. Continuare?', { titolo: 'Ripristino backup', ok: 'Ripristina', danger: true }))) { fileInp.value = ''; return; }
    try {
      const file = fileInp.files[0];
      const isJSON = file.name.toLowerCase().endsWith('.json');
      if (!isJSON) {
        try { await caricaXlsx(); } catch { toast('Per i file Excel serve la connessione la prima volta. Usa un backup .json.'); fileInp.value = ''; return; }
      }
      const r = isJSON ? await importaJSON(file) : await importaBackup(file);
      let msg = `Ripristinati ${r.movimenti} movimenti`;
      if (r.preservati && r.preservati.length) {
        const nomi = { mutuo: 'mutuo', finanziamenti: 'finanziamenti', ricorrenti: 'ricorrenti', eventiMutuo: 'eventi', tag: 'tag' };
        const lista = r.preservati.map(s => nomi[s] || s).filter(Boolean);
        if (lista.length) msg += ` · ${lista.join(', ')} mantenuti dal dispositivo`;
      }
      toast(msg);
      navigate('spese');
    } catch (e) { console.error('Errore import:', e); toast('Errore import: ' + (e.message || e)); }
    fileInp.value = '';
  });

  // bulk tag
  root.querySelector('#gestisci-tag').addEventListener('click', () => navigate('tag'));
  root.querySelector('#bulk-tag').addEventListener('click', () => _bulkTag(root));

  // navigazione
  root.querySelector('#go-energia').addEventListener('click', () => navigate('energia'));
  root.querySelector('#go-stipendi').addEventListener('click', () => navigate('stipendi'));
  root.querySelector('#go-fisco').addEventListener('click', () => navigate('fisco'));
  root.querySelector('#go-conti').addEventListener('click', () => navigate('conti'));
  root.querySelector('#go-cat').addEventListener('click', () => navigate('categorie'));

  // reset
  root.querySelector('#reset').addEventListener('click', async () => {
    if (!(await conferma('Verranno eliminati TUTTI i dati in modo irreversibile.', { titolo: 'Azzera tutto', ok: 'Continua', danger: true }))) return;
    if (!(await conferma('Ultima conferma: azzerare davvero tutto?', { titolo: 'Azzera tutto', ok: 'Azzera tutto', danger: true }))) return;
    for (const s of STORE_NAMES) await dbClear(s);
    await refreshAll();
    toast('Dati azzerati');
    location.reload();
  });
};

// Bulk tag: cerca -> seleziona risultati -> applica tag
const _bulkTag = (root) => {
  apriSheet('Applica tag in blocco', `
    <label class="meta">1. Cerca i movimenti (descrizione, categoria...)</label>
    <div class="searchbar" style="margin:8px 0 12px"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg><input id="bt-q" placeholder="Es. Palermo, hotel..." autocomplete="off"></div>
    <div id="bt-ris" style="max-height:300px;overflow-y:auto"></div>
    <label class="meta" style="margin-top:12px;display:block">2. Tag da applicare</label>
    <input id="bt-tag" placeholder="Es. SiciliaLuglio2025" style="width:100%;padding:13px;border-radius:12px;background:var(--surface-2);border:1px solid var(--line);color:var(--txt);font-size:16px;margin:8px 0 12px">
    <button class="btn btn-primary" id="bt-ok">Applica a tutti i selezionati</button>
  `, (body, chiudi) => {
    const q = body.querySelector('#bt-q');
    const ris = body.querySelector('#bt-ris');
    let selezionati = new Set();

    const cerca = () => {
      const { risultati } = cercaMovimenti(q.value);
      if (!q.value.trim()) { ris.innerHTML = '<div class="meta" style="padding:8px">Scrivi per cercare</div>'; return; }
      ris.innerHTML = risultati.slice(0, 100).map(m => `
        <div class="mov u-cur-pointer" data-id="${m.id}">
          <div class="spunta ${selezionati.has(m.id) ? 'on' : ''}">${selezionati.has(m.id) ? '✓' : ''}</div>
          <div class="body"><div class="d1">${escapeHtml(m.desc || m.cat)}</div><div class="d2">${fmtDataEstesaAnno(m.data)} · ${fmtEUR(m.imp)}</div></div>
        </div>`).join('');
      ris.querySelectorAll('[data-id]').forEach(el => el.addEventListener('click', () => {
        const id = el.dataset.id;
        if (selezionati.has(id)) selezionati.delete(id); else selezionati.add(id);
        cerca();
      }));
    };
    q.addEventListener('input', cerca);
    cerca();

    body.querySelector('#bt-ok').addEventListener('click', async () => {
      const tag = body.querySelector('#bt-tag').value.trim();
      if (!tag) { toast('Inserisci un tag'); return; }
      if (!selezionati.size) { toast('Seleziona almeno un movimento'); return; }
      const n = await applicaTagBulk(Array.from(selezionati), tag);
      chiudi(); toast(`Tag applicato a ${n} movimenti`);
    });
  });
};

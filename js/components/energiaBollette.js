// energiaBollette.js — Schermate di dettaglio della sezione Energia:
// form inserimento/modifica bolletta, dettaglio singola bolletta, storico completo.

import { state } from '../core/store.js';
import { fmtEUR, escapeHtml, round2, fmtNum, conta } from '../core/utils.js';
import { navigate, currentRoute } from '../core/router.js';
import { toast } from '../core/utils.js';
import { safeWrite } from '../core/db.js';
import { conferma, gruppiHTML, agganciaGruppi } from './shared.js';
import {
  bollettaById, kpiBolletta, composizioneBolletta, componiBolletta, giorniTra, salvaBolletta, eliminaBolletta,
  fornitoriUsati, bolletteComplete, anniDisponibili, mese3, bolletteOrdinate,
} from '../services/energiaService.js';
import { _rigaBollettaHTML } from './energia.js';

const FULMINE = '<svg viewBox="0 0 24 24"><path d="M13 2 4.5 13.5H11l-1 8.5L19.5 10H13z"/></svg>';

// ═══════════════════════════════════════════════════════════════════════════
// FORM — inserimento / modifica bolletta
// ═══════════════════════════════════════════════════════════════════════════
export const renderBollettaForm = async (root) => {
  const params = currentRoute().params || {};
  const esistente = params.id ? bollettaById(params.id) : null;
  document.getElementById('view-title').textContent = esistente ? 'Modifica bolletta' : 'Nuova bolletta';

  const b = esistente || { tariffa: 'Bioraria' };
  const fornitori = fornitoriUsati();
  const val = (v) => v == null ? '' : String(v).replace('.', ',');

  root.innerHTML = `
    ${!esistente ? `
    <div class="card" style="padding:12px 14px;margin-bottom:12px">
      <button class="btn btn-secondary" id="pdf-import" style="width:100%;display:flex;align-items:center;justify-content:center;gap:8px">
        <svg viewBox="0 0 24 24" style="width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.9"><path d="M14 3v5h5M14 3H6a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5V8L14 3z"/><path d="M12 11v6M9.5 14.5 12 17l2.5-2.5"/></svg>
        Importa da PDF bolletta
      </button>
      <input type="file" id="pdf-file" accept="application/pdf" hidden>
      <div class="eprice-note" style="margin-top:8px;margin-bottom:0">Solo PDF Dolomiti Energia · controlla i valori</div>
    </div>` : ''}
    <div class="card">
      <div class="fld"><label for="f-forn">Fornitore</label>
        <input id="f-forn" list="forn-list" value="${escapeHtml(b.fornitore || '')}" placeholder="Es. Enel, ENGIE…" class="sheet-input" autocomplete="off">
        <datalist id="forn-list">${fornitori.map(f => `<option value="${escapeHtml(f)}">`).join('')}</datalist>
      </div>
      <div class="fld"><label for="f-off">Offerta <span class="opt">(facoltativo)</span></label>
        <input id="f-off" value="${escapeHtml(b.offerta || '')}" placeholder="Nome dell'offerta" class="sheet-input">
      </div>
      <div class="due-campi">
        <div class="fld"><label for="f-dal">Periodo dal</label><input type="date" id="f-dal" value="${b.dal || ''}" class="sheet-input"></div>
        <div class="fld"><label for="f-al">al</label><input type="date" id="f-al" value="${b.al || ''}" class="sheet-input"></div>
      </div>
      <div class="fld"><label>Tipo tariffa</label>
        <div class="seg-tab" id="f-tariffa">
          <button data-t="Bioraria" class="${b.tariffa !== 'Monoraria' ? 'on' : ''}">Bioraria (F1/F2/F3)</button>
          <button data-t="Monoraria" class="${b.tariffa === 'Monoraria' ? 'on' : ''}">Monoraria</button>
        </div>
      </div>
      <div class="fld" id="f-fasce-wrap">
        <label>Consumo per fascia (kWh)</label>
        <div class="fasce-in">
          <div class="fi"><label>F1</label><input type="text" inputmode="numeric" id="f-f1" value="${val(b.kwhF1)}" class="sheet-input"></div>
          <div class="fi"><label>F2</label><input type="text" inputmode="numeric" id="f-f2" value="${val(b.kwhF2)}" class="sheet-input"></div>
          <div class="fi"><label>F3</label><input type="text" inputmode="numeric" id="f-f3" value="${val(b.kwhF3)}" class="sheet-input"></div>
        </div>
      </div>
      <div class="fld" id="f-tot-wrap" style="display:none">
        <label>Consumo totale (kWh)</label>
        <input type="text" inputmode="numeric" id="f-kwhtot" value="${val(b.kwhTot)}" class="sheet-input">
      </div>
      <div class="fld"><label for="f-tot">Totale bolletta (€)</label>
        <input type="text" inputmode="decimal" id="f-tot" value="${val(b.totale)}" placeholder="0,00" class="sheet-input">
      </div>
    </div>

    <div class="section-lbl"><span>Dettaglio costi <span class="opt">· facoltativo</span></span></div>
    <div class="card">
      <div class="due-campi">
        <div class="fld"><label for="f-materia">Materia energia (€)</label><input type="text" inputmode="decimal" id="f-materia" value="${val(b.materia)}" class="sheet-input" style="color:var(--blue-2)"></div>
        <div class="fld"><label for="f-trasp">Trasporto (€)</label><input type="text" inputmode="decimal" id="f-trasp" value="${val(b.trasporto)}" class="sheet-input"></div>
      </div>
      <div class="due-campi">
        <div class="fld"><label for="f-oneri">Oneri (€)</label><input type="text" inputmode="decimal" id="f-oneri" value="${val(b.oneri)}" class="sheet-input"></div>
        <div class="fld"><label for="f-accise">Accise (€)</label><input type="text" inputmode="decimal" id="f-accise" value="${val(b.accise)}" class="sheet-input"></div>
      </div>
      <div class="due-campi">
        <div class="fld"><label for="f-iva">IVA (€)</label><input type="text" inputmode="decimal" id="f-iva" value="${val(b.iva)}" class="sheet-input"></div>
        <div class="fld"><label for="f-canone">Canone TV (€)</label><input type="text" inputmode="decimal" id="f-canone" value="${val(b.canone)}" class="sheet-input"></div>
      </div>
      <div class="fld"><label for="f-altri">Altri importi (€, sconti col meno)</label><input type="text" inputmode="decimal" id="f-altri" value="${val(b.altri)}" class="sheet-input"></div>
    </div>

    <div class="u-mt-18"><button class="btn btn-primary" id="f-salva">${esistente ? 'Salva modifiche' : 'Salva bolletta'}</button></div>
  `;

  // toggle tariffa: mostra fasce (bioraria) o totale (monoraria)
  let tariffa = b.tariffa === 'Monoraria' ? 'Monoraria' : 'Bioraria';
  const applicaTariffa = () => {
    root.querySelector('#f-fasce-wrap').style.display = tariffa === 'Monoraria' ? 'none' : 'block';
    root.querySelector('#f-tot-wrap').style.display = tariffa === 'Monoraria' ? 'block' : 'none';
  };
  applicaTariffa();
  root.querySelector('#f-tariffa').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-t]'); if (!btn) return;
    tariffa = btn.dataset.t;
    root.querySelectorAll('#f-tariffa button').forEach(x => x.classList.toggle('on', x === btn));
    applicaTariffa();
  });

  // ── IMPORT DA PDF (solo nuova bolletta): estrae i dati e precompila i campi.
  // L'utente resta l'ultimo controllo: verifica e salva.
  const pdfBtn = root.querySelector('#pdf-import');
  if (pdfBtn) {
    const pdfFile = root.querySelector('#pdf-file');
    pdfBtn.addEventListener('click', () => pdfFile.click());
    pdfFile.addEventListener('change', async () => {
      const file = pdfFile.files && pdfFile.files[0];
      if (!file) return;
      pdfBtn.disabled = true;
      const testoBtn = pdfBtn.innerHTML;
      pdfBtn.innerHTML = 'Lettura in corso…';
      try {
        const { estraiBollettaDaPDF } = await import('../services/pdfBolletta.js');
        const { dati, campiTrovati, mensili } = await estraiBollettaDaPDF(file);
        const setV = (sel, v) => { const el = root.querySelector(sel); if (el && v != null) el.value = String(v).replace('.', ','); };
        if (dati.fornitore) root.querySelector('#f-forn').value = dati.fornitore;
        if (dati.offerta) root.querySelector('#f-off').value = dati.offerta;
        if (dati.dal) root.querySelector('#f-dal').value = dati.dal;
        if (dati.al) root.querySelector('#f-al').value = dati.al;
        // fasce presenti -> vista Bioraria (dati più ricchi); altrimenti Monoraria col totale
        if (dati.kwhF1 != null) {
          root.querySelector('#f-tariffa [data-t="Bioraria"]').click();
          setV('#f-f1', dati.kwhF1); setV('#f-f2', dati.kwhF2); setV('#f-f3', dati.kwhF3);
        } else if (dati.kwhTot != null) {
          root.querySelector('#f-tariffa [data-t="Monoraria"]').click();
          setV('#f-kwhtot', dati.kwhTot);
        }
        setV('#f-tot', dati.totale);
        setV('#f-materia', dati.materia); setV('#f-trasp', dati.trasporto);
        setV('#f-oneri', dati.oneri); setV('#f-accise', dati.accise);
        setV('#f-iva', dati.iva); setV('#f-canone', dati.canone);
        // storico mensile: lo salvo in silenzio, avviso solo se qualcosa contrasta
        let nota = '';
        if (mensili && Object.keys(mensili).length) {
          const { salvaConsumiMensili } = await import('../services/energiaService.js');
          const esito = await salvaConsumiMensili(mensili);
          if (esito.conflitti.length) {
            nota = ` · ATTENZIONE: ${conta(esito.conflitti.length, 'mese', 'mesi')} con valori diversi dall'archivio`;
          } else if (esito.nuovi) {
            nota = ` · ${conta(esito.nuovi, 'mese', 'mesi')} di consumo reale in più`;
          }
        }
        toast(campiTrovati >= 3
          ? `Letti ${campiTrovati} campi dal PDF${nota}: verifica i valori e salva`
          : `Campi bolletta non riconosciuti (compilali a mano)${nota}`);
      } catch (err) {
        toast(err.message || 'Lettura PDF non riuscita');
      } finally {
        pdfBtn.disabled = false;
        pdfBtn.innerHTML = testoBtn;
        pdfFile.value = '';
      }
    });
  }

  root.querySelector('#f-salva').addEventListener('click', async () => {
    const numF = (id) => { const v = root.querySelector(id).value.trim().replace('−', '-').replace(',', '.'); return v === '' ? null : parseFloat(v); };
    const intF = (id) => { const v = root.querySelector(id).value.trim(); return v === '' ? 0 : parseInt(v) || 0; };
    const forn = root.querySelector('#f-forn').value.trim();
    const dal = root.querySelector('#f-dal').value, al = root.querySelector('#f-al').value;
    const totale = numF('#f-tot');

    if (!forn) { toast('Inserisci il fornitore'); return; }
    if (!dal || !al) { toast('Inserisci il periodo'); return; }
    if (al < dal) { toast('Il periodo "al" deve essere dopo "dal"'); return; }
    if (!totale || totale <= 0) { toast('Inserisci il totale della bolletta'); return; }

    const dati = {
      numero: esistente?.numero || null,
      fornitore: forn, offerta: root.querySelector('#f-off').value.trim(),
      dal, al, tariffa,
      kwhF1: intF('#f-f1'), kwhF2: intF('#f-f2'), kwhF3: intF('#f-f3'),
      kwhTot: tariffa === 'Monoraria' ? intF('#f-kwhtot') : 0,
      totale,
      materia: numF('#f-materia'), trasporto: numF('#f-trasp'),
      oneri: numF('#f-oneri'), accise: numF('#f-accise'), iva: numF('#f-iva'),
      canone: numF('#f-canone'), altri: numF('#f-altri'),
      // il form non ha questi campi: senza riportarli, modificare una bolletta
      // precaricata cancellava bonus e nota
      bonus: esistente?.bonus ?? null, note: esistente?.note ?? null,
    };
    if (dati.kwhTot === 0 && dati.kwhF1 + dati.kwhF2 + dati.kwhF3 === 0) { toast('Inserisci il consumo in kWh'); return; }

    const obj = componiBolletta(dati, esistente?.id);
    const ok = await safeWrite(() => salvaBolletta(obj), esistente ? 'Modifiche non salvate' : 'Bolletta non salvata');
    if (!ok) return;
    toast(esistente ? 'Bolletta aggiornata' : 'Bolletta salvata');
    navigate('energia');
  });
};

// ═══════════════════════════════════════════════════════════════════════════
// DETTAGLIO — singola bolletta
// ═══════════════════════════════════════════════════════════════════════════
export const renderBollettaDettaglio = async (root) => {
  const params = currentRoute().params || {};
  const b = bollettaById(params.id);
  document.getElementById('view-title').textContent = 'Bolletta';
  if (!b) { root.innerHTML = '<div class="empty" style="padding:40px">Bolletta non trovata</div>'; return; }

  const k = kpiBolletta(b);
  const comp = composizioneBolletta(b);
  const totFasce = (b.kwhF1 || 0) + (b.kwhF2 || 0) + (b.kwhF3 || 0);
  const pc = (v) => totFasce ? Math.round(v / totFasce * 100) : 0;
  const [y1, m1, g1] = b.dal.split('-'); const [y2, m2, g2] = b.al.split('-');

  root.innerHTML = `
    <div class="det-hero">
      <div class="forn"><b>${escapeHtml(b.fornitore)}</b>${b.offerta ? ' · ' + escapeHtml(b.offerta) : ''}</div>
      <div class="imp num">${fmtEUR(b.totale)}</div>
      <div class="per">${g1} ${mese3(+m1)} – ${g2} ${mese3(+m2)} ${y2} · ${b.giorni} giorni${b.tariffa ? ' · ' + escapeHtml(b.tariffa) : ''}</div>
    </div>

    <div class="det-grid">
      <div class="det-cell"><div class="k">Consumo</div><div class="v num">${b.kwhTot}<span class="u-fs-11"> kWh</span></div></div>
      <div class="det-cell"><div class="k">€/kWh medio</div><div class="v num">${k ? fmtNum(k.eurKwh, 3) : '—'}</div></div>
      <div class="det-cell"><div class="k">€/giorno</div><div class="v num">${k && k.eurGiorno != null ? fmtNum(k.eurGiorno, 2) : '—'}</div></div>
    </div>

    ${totFasce > 0 ? `
    <div class="section-lbl"><span>Consumo per fascia</span></div>
    <div class="efasce">
      <div class="efascia"><div class="dot" style="background:#1C3A6E"></div><div class="nm">F1 giorno</div><div class="pc num">${b.kwhF1 || 0}</div><div class="kw">${pc(b.kwhF1 || 0)}%</div></div>
      <div class="efascia"><div class="dot" style="background:var(--g-blu)"></div><div class="nm">F2 sera</div><div class="pc num">${b.kwhF2 || 0}</div><div class="kw">${pc(b.kwhF2 || 0)}%</div></div>
      <div class="efascia"><div class="dot" style="background:var(--g-viola)"></div><div class="nm">F3 notte</div><div class="pc num">${b.kwhF3 || 0}</div><div class="kw">${pc(b.kwhF3 || 0)}%</div></div>
    </div>` : ''}

    ${comp.length ? `
    <div class="section-lbl"><span>Composizione della spesa</span></div>
    <div class="card">
      ${comp.map(v => `<div class="ecomp-row">
        <div class="ecomp-nm">${escapeHtml(v.nome)}</div>
        <div class="ecomp-bar"><div class="ecomp-fill" style="width:${v.pct}%;background:${v.colore}"></div></div>
        <div class="ecomp-val num">${fmtEUR(v.val)}</div>
      </div>`).join('')}
    </div>` : ''}

    ${b.note ? `<div class="enote">${escapeHtml(b.note)}</div>` : ''}

    <div class="det-actions">
      <button class="btn btn-secondary" id="d-mod">Modifica</button>
      <button class="btn btn-danger" id="d-del">Elimina</button>
    </div>
  `;

  root.querySelector('#d-mod').addEventListener('click', () => navigate('bolletta-nuova', { id: b.id }));
  root.querySelector('#d-del').addEventListener('click', async () => {
    if (!(await conferma('Eliminare questa bolletta?', { danger: true, ok: 'Elimina' }))) return;
    const ok = await safeWrite(() => eliminaBolletta(b.id), 'Bolletta non eliminata');
    if (!ok) return;
    toast('Bolletta eliminata'); navigate('energia');
  });
};

// ═══════════════════════════════════════════════════════════════════════════
// STORICO — tutte le bollette, raggruppate per anno, con filtro fornitore
// ═══════════════════════════════════════════════════════════════════════════
let _filtroForn = null;
let _anniAperti = null;   // gli anni aperti, ricordati tornando da una bolletta

export const renderBolletteStorico = async (root) => {
  document.getElementById('view-title').textContent = 'Storico';
  const anni = anniDisponibili();
  const fornitori = fornitoriUsati();

  const bollFiltrate = (anno) => bolletteComplete()
    .filter(b => b.al.startsWith(anno))
    .filter(b => !_filtroForn || b.fornitore === _filtroForn);
  if (!_anniAperti) _anniAperti = new Set([anni[0]]);
  const gruppi = anni.map(anno => [anno, bollFiltrate(anno)]).filter(([, b]) => b.length).map(([anno, boll]) => ({
    chiave: anno, titolo: anno, n: boll.length,
    valore: `${fmtEUR(boll.reduce((s, b) => s + b.totale, 0))} · ${fmtNum(boll.reduce((s, b) => s + b.kwhTot, 0))} kWh`,
    corpo: () => `<div class="card u-p-0">${boll.map(b => _rigaBollettaHTML(b)).join('<div class="divider"></div>')}</div>`,
  }));
  // con un fornitore scelto si vede subito qualcosa, anche se i suoi anni erano chiusi
  if (gruppi.length && !gruppi.some(g => _anniAperti.has(g.chiave))) _anniAperti.add(gruppi[0].chiave);

  root.innerHTML = `
    <div class="efilters" id="efilters">
      <div class="echip ${!_filtroForn ? 'on' : ''}" data-forn="">Tutti</div>
      ${fornitori.map(f => `<div class="echip ${_filtroForn === f ? 'on' : ''}" data-forn="${escapeHtml(f)}">${escapeHtml(f)}</div>`).join('')}
    </div>
    ${gruppiHTML(gruppi, _anniAperti)}
  `;

  root.querySelector('#efilters').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-forn]'); if (!chip) return;
    _filtroForn = chip.dataset.forn || null;
    renderBolletteStorico(root);
  });
  const aggancia = (el) => el.querySelectorAll('[data-bolletta]').forEach(x =>
    x.addEventListener('click', () => navigate('bolletta-dettaglio', { id: x.dataset.bolletta })));
  aggancia(root);
  agganciaGruppi(root, gruppi, _anniAperti, aggancia);
};

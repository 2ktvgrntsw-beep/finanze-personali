// energia.js — Sezione Energia: monitoraggio spesa e consumo di energia elettrica.
// HOME: hero ultima bolletta, KPI per anno (titolo cliccabile -> pagina Riepilogo),
// fasce anno per anno, ripartizione media, spike-line prezzo, scomposizione costi
// per anno, heatmap mese x anno, confronto fornitori, storico recente.
// RIEPILOGO ANNO: stesse card + fasce e scomposizione costi MESE per MESE.

import { state } from '../core/store.js';
import { fmtEUR, escapeHtml, fmtNum, conta, fmtCorto, nomeMese, scalaTonda } from '../core/utils.js';
import { navigate } from '../core/router.js';
import { deltaKpiHTML, grigliaBarreHTML } from './shared.js';
import { costruisciSparkline, agganciaSparkline } from '../core/sparkline.js';
import {
  ultimaBolletta, kpiBolletta, aggregatoAnno, anniDisponibili, variazioneAnno,
  seriePrezzo, ripartizioneFasce, bolletteComplete, mese3,
  serieFasceAnnuale, heatmapConsumi, scomposizioneCostiAnnuale,
  scomposizioneCostiMensile, serieFasceMensile, confrontoFornitori, VOCI_COSTO,
} from '../services/energiaService.js';

const FULMINE = '<svg viewBox="0 0 24 24"><path d="M13 2 4.5 13.5H11l-1 8.5L19.5 10H13z"/></svg>';
const FASCE = [
  { k: 'f1', nome: 'F1 giorno', colore: '#1C3A6E' },
  { k: 'f2', nome: 'F2 sera', colore: '#2E9BFF' },
  { k: 'f3', nome: 'F3 notte', colore: '#7B6CFF' },
];

// stato modulo
let _annoKpi = null;           // anno selezionato per le card KPI (home)
let _annoRiep = null;          // anno selezionato nella pagina Riepilogo
let _tipoPrezzo = 'materia';   // 'materia' | 'totale' per la spike-line

const _fmtPeriodo = (dal, al) => {
  const [, m1, g1] = dal.split('-'); const [, m2, g2] = al.split('-');
  return `${g1}/${m1}–${g2}/${m2}`;
};

// ═══════════════════════════════════════════════════════════════════════════
// HOME
// ═══════════════════════════════════════════════════════════════════════════
export const renderEnergia = async (root) => {
  document.getElementById('view-title').textContent = 'Energia';

  const boll = bolletteComplete();
  if (!boll.length) {
    root.innerHTML = `<div class="card" style="text-align:center;padding:40px 20px">
      <p class="meta" style="margin:12px 0 18px">Non hai ancora nessuna bolletta registrata.</p>
      <button class="btn btn-primary" id="add-boll" style="width:auto;display:inline-flex;padding:11px 20px">Aggiungi la prima bolletta</button>
    </div>`;
    root.querySelector('#add-boll').addEventListener('click', () => navigate('bolletta-nuova'));
    return;
  }

  const anni = anniDisponibili();
  if (_annoKpi == null || !anni.includes(_annoKpi)) _annoKpi = anni[0];

  const u = ultimaBolletta();
  const k = kpiBolletta(u);
  const rip = ripartizioneFasce(6);

  root.innerHTML = `
    <!-- HERO ultima bolletta -->
    <div class="net-card energia-hero">
      <div class="net-row">
        <div class="ehero-forn">Ultima bolletta · <b>${escapeHtml(u.fornitore)}</b>${u.offerta ? `<br><span class="meta">${escapeHtml(u.offerta)}</span>` : ''}</div>
        ${u.tariffa ? `<span class="ebadge">${escapeHtml(u.tariffa)}</span>` : ''}
      </div>
      <div class="ehero-imp num">${fmtEUR(u.totale)}</div>
      <div class="ehero-meta">
        <div><div class="k">Periodo</div><div class="v num">${_fmtPeriodo(u.dal, u.al)}</div></div>
        <div><div class="k">Consumo</div><div class="v num">${u.kwhTot} kWh</div></div>
        <div><div class="k">€/kWh</div><div class="v num">${fmtNum(k.eurKwh, 3)}</div></div>
      </div>
    </div>

    <!-- RIEPILOGO ANNO (titolo cliccabile -> pagina dettaglio mensile) -->
    <div class="section-lbl u-mt-14">
      <span class="lbl-link" id="apri-riepilogo" role="button">Riepilogo anno <span class="lbl-chev">›</span></span>
      <div class="eyear" id="ekpi-year">
        <button id="ekpi-prev" aria-label="Anno precedente">‹</button>
        <span class="num" id="ekpi-lbl">${_annoKpi}</span>
        <button id="ekpi-next" aria-label="Anno successivo">›</button>
      </div>
    </div>
    <div class="ekpis" id="ekpis"></div>

    <!-- FASCE ANNO PER ANNO -->
    <div class="section-lbl"><span>Consumo per fasce · anno per anno</span></div>
    <div class="card">
      ${_legendaHTML(FASCE)}
      <div class="estack" id="g-fasce"></div>
    </div>

    <!-- RIPARTIZIONE media -->
    <div class="section-lbl"><span>Ripartizione media</span></div>
    <div class="efasce">
      ${FASCE.map((f, i) => `<div class="efascia"><div class="dot" style="background:${f.colore}"></div><div class="nm">${f.nome.split(' ')[0]}</div><div class="pc num">${[rip.p1, rip.p2, rip.p3][i]}%</div><div class="kw num">${[rip.f1, rip.f2, rip.f3][i]} kWh</div></div>`).join('')}
    </div>

    <!-- PREZZO nel tempo -->
    <div class="section-lbl"><span>Prezzo energia nel tempo</span>
      <div class="eprice-toggle" id="eprice-toggle">
        <button data-p="materia" class="${_tipoPrezzo === 'materia' ? 'on' : ''}">Materia</button>
        <button data-p="totale" class="${_tipoPrezzo === 'totale' ? 'on' : ''}">Totale</button>
      </div>
    </div>
    <div class="card">
      <div id="eprice-chart"></div>
      <div class="eprice-note">${_tipoPrezzo === 'materia'
        ? '€/kWh · solo materia'
        : '€/kWh · tutto compreso'}</div>
    </div>

    <!-- SCOMPOSIZIONE COSTI anno per anno -->
    <div class="section-lbl"><span>Voci di costo · anno per anno</span></div>
    <div class="card">
      ${_legendaHTML(VOCI_COSTO)}
      <div class="estack" id="g-costi"></div>
    </div>

    <!-- HEATMAP consumi -->
    <div class="section-lbl"><span>Consumi mese × anno</span></div>
    <div class="card" style="padding:14px 10px">
      <div id="g-heatmap"></div>
    </div>

    <!-- CONFRONTO FORNITORI -->
    <div class="section-lbl"><span>Confronto fornitori</span></div>
    <div class="card" id="g-fornitori"></div>

    <!-- STORICO recente -->
    <div class="section-lbl"><span>Storico bollette</span><span class="act" id="vedi-storico">Tutte (${state.bollette.length}) ›</span></div>
    <div class="card u-p-0">
      ${boll.slice(0, 4).map(b => _rigaBollettaHTML(b)).join('<div class="divider"></div>')}
    </div>

    <div class="u-ta-center u-mt-18">
      <button class="btn btn-primary" id="add-boll" style="width:auto;display:inline-flex;padding:12px 22px;gap:8px">
        <svg viewBox="0 0 24 24" style="width:18px;height:18px;stroke:#fff;fill:none;stroke-width:2.2"><path d="M12 5v14M5 12h14"/></svg>
        Aggiungi bolletta
      </button>
    </div>
  `;

  _renderKpi(root);
  _barreImpilate(root.querySelector('#g-fasce'), serieFasceAnnuale().map(d => ({ label: `'${d.anno.slice(2)}`, valori: d, tot: d.tot })), FASCE, v => `${fmtNum(v)} kWh`);
  _renderSpike(root);
  _barreImpilate(root.querySelector('#g-costi'), scomposizioneCostiAnnuale().map(d => ({ label: `'${d.anno.slice(2)}`, valori: d, tot: d.tot })), VOCI_COSTO, v => fmtEUR(v));
  _renderHeatmap(root.querySelector('#g-heatmap'));
  _renderFornitori(root.querySelector('#g-fornitori'), u.fornitore);

  // riepilogo anno cliccabile -> pagina mensile
  root.querySelector('#apri-riepilogo').addEventListener('click', () => {
    _annoRiep = _annoKpi;
    navigate('energia-anno');
  });

  // navigazione anno card KPI (mutazione locale)
  root.querySelector('#ekpi-prev').addEventListener('click', () => {
    const i = anni.indexOf(_annoKpi);
    if (i < anni.length - 1) { _annoKpi = anni[i + 1]; root.querySelector('#ekpi-lbl').textContent = _annoKpi; _renderKpi(root); }
  });
  root.querySelector('#ekpi-next').addEventListener('click', () => {
    const i = anni.indexOf(_annoKpi);
    if (i > 0) { _annoKpi = anni[i - 1]; root.querySelector('#ekpi-lbl').textContent = _annoKpi; _renderKpi(root); }
  });

  root.querySelector('#eprice-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-p]'); if (!btn) return;
    _tipoPrezzo = btn.dataset.p;
    renderEnergia(root);
  });

  root.querySelector('#vedi-storico').addEventListener('click', () => navigate('bollette-storico'));
  root.querySelector('#add-boll').addEventListener('click', () => navigate('bolletta-nuova'));
  root.querySelectorAll('[data-bolletta]').forEach(el =>
    el.addEventListener('click', () => navigate('bolletta-dettaglio', { id: el.dataset.bolletta })));
};

// ═══════════════════════════════════════════════════════════════════════════
// PAGINA RIEPILOGO ANNO (da click su "Riepilogo anno")
// ═══════════════════════════════════════════════════════════════════════════
export const renderEnergiaAnno = async (root) => {
  const anni = anniDisponibili();
  if (!anni.length) { document.getElementById('view-title').textContent = 'Riepilogo'; root.innerHTML = '<div class="empty">Nessun dato</div>'; return; }
  if (_annoRiep == null || !anni.includes(_annoRiep)) _annoRiep = anni[0];
  document.getElementById('view-title').textContent = `Riepilogo ${_annoRiep}`;

  root.innerHTML = `
    <div class="section-lbl u-mt-4"><span>Riepilogo anno</span>
      <div class="eyear">
        <button id="er-prev" aria-label="Anno precedente">‹</button>
        <span class="num" id="er-lbl">${_annoRiep}</span>
        <button id="er-next" aria-label="Anno successivo">›</button>
      </div>
    </div>
    <div class="ekpis" id="er-kpis"></div>

    <div class="section-lbl"><span>Consumo per fasce · mese per mese</span></div>
    <div class="card">
      ${_legendaHTML(FASCE)}
      <div class="estack" id="er-fasce"></div>
    </div>

    <div class="section-lbl"><span>Voci di costo · mese per mese</span></div>
    <div class="card">
      ${_legendaHTML(VOCI_COSTO)}
      <div class="estack" id="er-costi"></div>
    </div>
  `;

  const disegna = () => {
    document.getElementById('view-title').textContent = `Riepilogo ${_annoRiep}`;
    root.querySelector('#er-lbl').textContent = _annoRiep;
    _renderKpiIn(root.querySelector('#er-kpis'), _annoRiep);
    _barreImpilate(root.querySelector('#er-fasce'), serieFasceMensile(_annoRiep).map(d => ({ label: d.label, valori: d, tot: d.tot })), FASCE, v => `${fmtNum(v)} kWh`);
    _barreImpilate(root.querySelector('#er-costi'), scomposizioneCostiMensile(_annoRiep).map(d => ({ label: d.label, valori: d, tot: d.tot })), VOCI_COSTO, v => fmtEUR(v));
  };
  disegna();

  root.querySelector('#er-prev').addEventListener('click', () => {
    const i = anni.indexOf(_annoRiep);
    if (i < anni.length - 1) { _annoRiep = anni[i + 1]; disegna(); }
  });
  root.querySelector('#er-next').addEventListener('click', () => {
    const i = anni.indexOf(_annoRiep);
    if (i > 0) { _annoRiep = anni[i - 1]; disegna(); }
  });
};

// ═══════════════════════════════════════════════════════════════════════════
// riga bolletta riutilizzabile (home + storico)
// ═══════════════════════════════════════════════════════════════════════════
export const _rigaBollettaHTML = (b) => {
  const [y1, m1] = b.dal.split('-'); const [y2, m2] = b.al.split('-');
  const periodo = b.dal.slice(0, 7) === b.al.slice(0, 7) ? `${mese3(+m1)} ${y1}` : y1 === y2 ? `${mese3(+m1)} – ${mese3(+m2)} ${y2}` : `${mese3(+m1)} ${y1} – ${mese3(+m2)} ${y2}`;
  return `<div class="eboll" data-bolletta="${escapeHtml(b.id)}">
    <div class="eboll-ic">${FULMINE}</div>
    <div class="eboll-body">
      <div class="eboll-r1"><span class="eboll-nm">${periodo}</span><span class="eboll-imp num">${fmtEUR(b.totale)}</span></div>
      <div class="eboll-r2"><span class="eboll-sub">${escapeHtml(b.fornitore)}</span><span class="eboll-kwh num">${b.kwhTot} kWh</span></div>
    </div>
    <div class="eboll-chev">›</div>
  </div>`;
};

// ═══════════════════════════════════════════════════════════════════════════
// helper grafici
// ═══════════════════════════════════════════════════════════════════════════
const _legendaHTML = (segmenti) => `<div class="elegend">${segmenti.map(s =>
  `<span><i style="background:${s.colore}"></i>${escapeHtml(s.nome)}</span>`).join('')}</div>`;

// Barre impilate GENERICHE, altezze PROPORZIONALI al totale. La selezione di una
// barra (tap) evidenzia la colonna e mostra il dettaglio in un PANNELLO FISSO
// sotto il grafico: niente popup che copre le barre.
// dati: [{ label, valori: {k: v}, tot }] · segmenti: [{ k, nome, colore }]
export const _barreImpilate = (cont, dati, segmenti, fmtTip) => {
  if (!dati.length) { cont.innerHTML = '<div class="empty" style="padding:30px 0">Nessun dato</div>'; return; }
  const scala = scalaTonda(0, Math.max(...dati.map(d => d.tot), 1));
  // totale sopra la barra: per esteso se ci sta nella colonna, altrimenti corto ("2,4k")
  const largCol = 290 / dati.length - 2;
  const interi = dati.map(d => fmtNum(d.tot));
  const totali = Math.max(...interi.map(t => t.length)) * 6.4 <= largCol ? interi : dati.map(d => fmtCorto(d.tot));
  const AREA = 128;   // px dalla base alla linea più alta
  cont.innerHTML = `<div class="ebars-area">${grigliaBarreHTML(scala, AREA)}` + dati.map((d, i) => {
    const hPx = Math.max(4, Math.round(d.tot / scala.max * AREA));
    const positivi = segmenti.map(s => Math.max(0, d.valori[s.k] || 0));
    const sommaPos = positivi.reduce((a, b) => a + b, 0) || 1;
    return `<div class="escol" data-bar-idx="${i}">
      <div class="estot num">${totali[i]}</div>
      <div class="ebar-wrap" style="height:${hPx}px">
        ${segmenti.map((s, j) => `<div class="ebar-seg" style="height:${(positivi[j] / sommaPos * 100).toFixed(1)}%;background:${s.colore}"></div>`).join('')}
      </div>
      <div class="eslbl">${escapeHtml(d.label)}</div>
    </div>`;
  }).join('') + `</div><div class="ebar-detail"></div>`;

  const area = cont.querySelector('.ebars-area');
  const detail = cont.querySelector('.ebar-detail');
  let aperto = -1;
  const seleziona = (i) => {
    if (aperto === i) {   // secondo tap: deseleziona
      aperto = -1;
      area.classList.remove('has-sel');
      area.querySelectorAll('.escol').forEach(c => c.classList.remove('sel'));
      detail.innerHTML = '';
      return;
    }
    aperto = i;
    area.classList.add('has-sel');
    area.querySelectorAll('.escol').forEach((c, j) => c.classList.toggle('sel', j === i));
    const d = dati[i];
    detail.innerHTML = `<div class="ed-title">${escapeHtml(d.label)} · <b class="num">${fmtTip(d.tot)}</b></div>
      <div class="ed-rows">${segmenti.map(s => {
        const v = d.valori[s.k] || 0;
        if (Math.abs(v) < 0.005) return '';
        return `<span class="ed-item"><i style="background:${s.colore}"></i>${escapeHtml(s.nome)} <b class="num">${fmtTip(v)}</b></span>`;
      }).join('')}</div>`;
  };
  area.querySelectorAll('[data-bar-idx]').forEach(col =>
    col.addEventListener('click', () => seleziona(parseInt(col.dataset.barIdx))));
  seleziona(dati.length - 1);   // si apre sul periodo piu' recente
};

// Card KPI di un anno dentro un contenitore.
const _renderKpiIn = (cont, anno) => {
  const agg = aggregatoAnno(anno);
  if (!agg) { cont.innerHTML = `<div class="empty" style="grid-column:1/-1;padding:20px 0">Nessuna bolletta nel ${anno}</div>`; return; }
  const contro = agg.mesi.length < 12 ? `stessi mesi ${anno - 1}` : anno - 1;
  const vG = variazioneAnno(anno, 'eurGiorno'), vP = variazioneAnno(anno, 'eurKwh');
  const vS = variazioneAnno(anno, 'spesa'), vC = variazioneAnno(anno, 'consumo');
  cont.innerHTML = `
    <div class="ekpi"><div class="k">Costo/giorno</div><div class="v num">${fmtEUR(agg.eurGiorno)}</div>${deltaKpiHTML(vG, contro)}</div>
    <div class="ekpi"><div class="k">Prezzo medio</div><div class="v num">${fmtNum(agg.eurKwh, 3)}<small> €/kWh</small></div>${deltaKpiHTML(vP, contro)}</div>
    <div class="ekpi"><div class="k">Spesa ${anno}</div><div class="v num">${fmtEUR(agg.spesa)}</div>${deltaKpiHTML(vS, contro)}</div>
    <div class="ekpi"><div class="k">Consumo ${anno}</div><div class="v num">${fmtNum(agg.consumo)}<small> kWh</small></div>${deltaKpiHTML(vC, contro)}</div>`;
};
const _renderKpi = (root) => _renderKpiIn(root.querySelector('#ekpis'), _annoKpi);

const _renderSpike = (root) => {
  const serie = seriePrezzo(_tipoPrezzo);
  const cont = root.querySelector('#eprice-chart');
  if (serie.length < 2) { cont.innerHTML = '<div class="empty u-p-20-0">Storico insufficiente</div>'; return; }
  const punti = serie.map(s => ({ label: s.label, valore: s.valore }));
  const { svg, dataAttr } = costruisciSparkline(punti, {
    vw: 320, vh: 130, padX: 10, padTop: 14, padBot: 26, scala: true,
    idLinea: 'enprice', idArea: 'enpricea',
    coloreLinea0: '#2E9BFF', coloreLinea1: '#22E39A',
    larghezzaLinea: 2.2, mostraEtichette: true, mostraUltimoPunto: true,
  });
  cont.innerHTML = `<div class="spark spark-energia" ${dataAttr}>${svg}<div class="spark-vline"></div><div class="spark-tip"></div></div>`;
  agganciaSparkline(cont.querySelector('.spark'), (v) => fmtNum(v, 3) + ' €/kWh');
};

// MAPPA mese × anno, usata da Energia e Stipendi: anni dal piu' vecchio, un solo colore per
// cella (piu' pieno = valore piu' alto), tocco = valore esatto nel pannello sotto.
// La scala va dal minimo al 90° percentile: un solo mese fuori misura (tredicesima)
// non appiattisce tutti gli altri. L'opacita' si ferma dove il testo chiaro resta leggibile.
// `cella(anno, mese)` → { v, colore: [r,g,b], testo, dettaglio } oppure null.
export const _mappaMesi = (cont, anni, cella, scala = null) => {
  const celle = anni.map(a => Array.from({ length: 12 }, (_, m) => cella(a, m + 1)));
  const vals = celle.flat().filter(Boolean).map(c => c.v).sort((x, y) => x - y);
  if (!vals.length) { cont.innerHTML = '<div class="empty">Nessun dato</div>'; return; }
  const alto = vals[Math.floor((vals.length - 1) * 0.9)];
  // con la scala di colori anche il basso si taglia al 10%: un mese a meta' (il primo) non la schiaccia
  const min = scala ? vals[Math.floor((vals.length - 1) * 0.1)] : vals[0];
  const quota = (v) => Math.max(0, Math.min(1, (v - min) / (alto - min || 1)));
  const sfondo = (c) => (scala ? `rgb(${scala(quota(c.v)).join()})` : `rgba(${c.colore.join()},${(0.14 + quota(c.v) * 0.46).toFixed(2)})`);
  cont.innerHTML = `<div class="hm-grid" style="grid-template-columns:30px repeat(${anni.length},minmax(0,1fr))">
    <div class="hm-lbl"></div>${anni.map(a => `<div class="hm-head num">'${String(a).slice(2)}</div>`).join('')}
    ${Array.from({ length: 12 }, (_, m) => `<div class="hm-lbl">${mese3(m + 1)}</div>` + anni.map((a, i) => {
      const c = celle[i][m];
      return c ? `<div class="hm-cell num ${scala ? 'piena' : ''}" data-cella="${i}-${m}" style="background:${sfondo(c)}">${c.testo}</div>` : '<div class="hm-cell vuota"></div>';
    }).join('')).join('')}
  </div>${scala ? `<div class="hm-scala">Basso <i style="background:linear-gradient(90deg,${[0, .5, 1].map(q => `rgb(${scala(q).join()})`).join()})"></i> Alto</div>` : ''}<div class="ebar-detail"></div>`;
  const det = cont.querySelector('.ebar-detail');
  cont.querySelectorAll('[data-cella]').forEach(el => el.addEventListener('click', () => {
    const era = el.classList.contains('sel');
    cont.querySelectorAll('.hm-cell.sel').forEach(x => x.classList.remove('sel'));
    if (era) { det.innerHTML = ''; return; }
    el.classList.add('sel');
    const [i, m] = el.dataset.cella.split('-').map(Number);
    det.innerHTML = `<div class="ed-title">${nomeMese(m)} ${anni[i]} · <b class="num">${celle[i][m].dettaglio}</b></div>`;
  }));
};

// Consumo: verde = basso, giallo = medio, rosso = alto (come le etichette energetiche)
const SCALA_CONSUMO = [[52, 184, 120], [244, 200, 66], [236, 92, 80]];
export const coloreConsumo = (q) => {
  const i = q < 0.5 ? 0 : 1, t = q * 2 - i;
  return SCALA_CONSUMO[i].map((x, k) => Math.round(x + (SCALA_CONSUMO[i + 1][k] - x) * t));
};

const _renderHeatmap = (cont) => {
  const { anni, celle } = heatmapConsumi();
  _mappaMesi(cont, anni, (a, m) => {
    const v = celle[`${a}-${m}`];
    return v == null ? null : { v, testo: fmtNum(v), dettaglio: `${fmtNum(v)} kWh` };
  }, coloreConsumo);
};

// Confronto fornitori: €/kWh medio tutto compreso, dal più economico.
const _renderFornitori = (cont, fornAttuale) => {
  const forn = confrontoFornitori();
  if (!forn.length) { cont.innerHTML = '<div class="empty">Nessun dato</div>'; return; }
  const maxP = Math.max(...forn.map(f => f.eurKwh));
  cont.innerHTML = forn.map((f, i) => {
    const w = (f.eurKwh / maxP * 100).toFixed(0);
    const attuale = f.fornitore === fornAttuale;
    const migliore = i === 0;
    return `<div class="fr-row">
      <div class="fr-head">
        <span class="fr-nome">${escapeHtml(f.fornitore)}${attuale ? ' <span class="fr-badge">attuale</span>' : ''}</span>
        <span class="fr-val num">${fmtNum(f.eurKwh, 3)} €/kWh</span>
      </div>
      <div class="fr-bar"><div class="fr-fill" style="width:${w}%;background:${migliore ? 'linear-gradient(90deg,#22E39A,#5FC3FF)' : 'linear-gradient(90deg,#1C7BE0,#2E9BFF)'}"></div></div>
      <div class="fr-sub">'${f.dal.slice(2, 4)}–'${f.al.slice(2, 4)} · ${conta(f.n, 'bolletta', 'bollette')} · ${fmtNum(f.kwh)} kWh · ${fmtEUR(f.spesa)}</div>
    </div>`;
  }).join('') + `<div class="eprice-note u-mt-6">€/kWh medio · tutto compreso</div>`;
};

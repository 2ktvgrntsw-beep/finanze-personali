// sparkline.js — FONTE UNICA per i grafici sparkline dell'app.
//
// Dalla 3.94 qui stanno anche il DETTAGLIO di un grafico (`dettaglioGraficoHTML`: un solo
// riquadro fisso sotto, mai finestrelle sopra ai dati) e il tocco (`scorriGrafico`), usati
// da tutti i grafici: curve, barre, mappe e ritmo di spesa.
//
// Uso: `root.innerHTML = sparklineHTML(punti, opzioni)`, poi
//      `agganciaSparkline(root.querySelector('.spark'), fmtValore)`.
//
// `punti`: array di { label, valore }.
// `opzioni`: { vw, vh, padX, padTop, padBot, idArea, mostraEtichette, mostraDots,
//              mostraUltimoPunto, scala }. I colori sono uno solo per tutti (styles.css).
// `scala: true`: linee di riferimento a valori tondi, scritti a sinistra (3.92).

import { escapeHtml, scalaTonda, fmtTacca } from './utils.js';

const MARGINE_SCALA = 40;   // spazio a sinistra per i valori della scala

const DEFAULT = {
  vw: 320, vh: 150, padX: 12, padTop: 16, padBot: 30,
  idArea: 'spkArea',
  mostraEtichette: true,   // etichette mesi sull'asse, con la loro linea verticale
  mostraDots: false,       // pallino su ogni punto (oltre all'ultimo)
  mostraUltimoPunto: true, // pallino sull'ultimo punto
};

// Costruisce il path della linea e dell'area sotto. Curva cubica MONOTONA (Fritsch-Carlson):
// fra due punti non sale mai sopra il piu' alto ne' scende sotto il piu' basso. La
// catmull-rom di prima disegnava avvallamenti e gobbe che nei dati non c'erano (3.83).
const _paths = (pts, vh, padBot) => {
  const n = pts.length;
  if (n < 2) return { line: '', area: '' };
  const dx = [], pend = [], m = [];
  for (let i = 0; i < n - 1; i++) { dx.push(pts[i + 1][0] - pts[i][0]); pend.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1)); }
  m.push(pend[0]);
  for (let i = 1; i < n - 1; i++) m.push(pend[i - 1] * pend[i] <= 0 ? 0 : (pend[i - 1] + pend[i]) / 2);
  m.push(pend[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (pend[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / pend[i], b = m[i + 1] / pend[i], h = Math.hypot(a, b);
    if (h > 3) { m[i] = 3 * a / h * pend[i]; m[i + 1] = 3 * b / h * pend[i]; }
  }
  const f = (v) => v.toFixed(1);
  let line = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], t = dx[i] / 3;
    line += ` C${f(x0 + t)} ${f(y0 + m[i] * t)} ${f(x1 - t)} ${f(y1 - m[i + 1] * t)} ${f(x1)} ${f(y1)}`;
  }
  const area = line + ` L${f(pts[n - 1][0])} ${vh - padBot} L${f(pts[0][0])} ${vh - padBot} Z`;
  return { line, area };
};

// Ritorna { svg, dataAttr }: dataAttr ha i dati serializzati e la geometria per il tocco.
export const costruisciSparkline = (punti, opzioni = {}) => {
  const o = { ...DEFAULT, ...opzioni };
  if (!punti || punti.length < 2) return { svg: '', dataAttr: '' };

  const vals = punti.map(p => p.valore);
  let min = Math.min(...vals), max = Math.max(...vals), linee = null;
  if (o.scala) {
    linee = scalaTonda(min, max);
    ({ min, max } = linee);
  }
  const range = max - min || 1;
  const sx = o.scala ? MARGINE_SCALA : o.padX;
  const nx = i => sx + (i / (punti.length - 1)) * (o.vw - sx - o.padX);
  const ny = v => o.vh - o.padBot - ((v - min) / range) * (o.vh - o.padTop - o.padBot);
  const pts = punti.map((p, i) => [nx(i), ny(p.valore)]);

  const { line, area } = _paths(pts, o.vh, o.padBot);
  const last = pts[pts.length - 1];

  // dots: opzionali su tutti i punti; l'ultimo sempre evidenziato se richiesto
  let dots = '';
  if (o.mostraDots) {
    dots = pts.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3" class="graf-punto"/>`).join('');
  } else if (o.mostraUltimoPunto) {
    dots = `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4" class="graf-punto"/>`;
  }

  // etichette: prima (start), metà (middle), ultima (end) — o tutte se poche
  let labels = '', colonne = '';
  if (o.mostraEtichette) {
    const idxs = punti.length <= 6
      ? punti.map((_, i) => i)
      : [0, Math.floor(punti.length / 2), punti.length - 1];
    const ancora = (i) => i === 0 ? 'start' : i === punti.length - 1 ? 'end' : 'middle';
    labels = idxs.map(i => `<text x="${nx(i).toFixed(1)}" y="${o.vh - 8}" text-anchor="${ancora(i)}" class="spark-ax">${escapeHtml(punti[i].label)}</text>`).join('');
    colonne = idxs.map(i => `<line x1="${nx(i).toFixed(1)}" x2="${nx(i).toFixed(1)}" y1="${o.padTop}" y2="${o.vh - o.padBot}" class="spark-col"/>`).join('');
  }

  const scala = !linee ? '' : linee.valori.map(v => {
    const y = ny(v).toFixed(1);
    return `<line x1="${sx}" x2="${o.vw - o.padX}" y1="${y}" y2="${y}" class="spark-riga"/>`
      + `<text x="${sx - 6}" y="${(ny(v) + 4).toFixed(1)}" text-anchor="end" class="spark-ax">${fmtTacca(v, linee.passo)}</text>`;
  }).join('');

  const svg = `<svg viewBox="0 0 ${o.vw} ${o.vh}" preserveAspectRatio="xMidYMid meet">
    ${areaGrafico(o.idArea)}
    ${scala}${scala ? colonne : ''}
    <path d="${area}" fill="url(#${o.idArea})"/>
    <path d="${line}" fill="none" class="graf-linea"/>
    <line class="graf-sel" x1="0" x2="0" y1="${o.padTop}" y2="${o.vh - o.padBot}"/>
    ${dots}
    ${labels}
  </svg>`;

  const dataJson = escapeHtml(JSON.stringify(punti.map(p => ({ l: p.label, v: p.valore }))));
  const dataAttr = `data-spark='${dataJson}' data-vw="${o.vw}" data-padx="${o.padX}" data-sx="${sx}"`;

  return { svg, dataAttr };
};

// Sfumatura sotto alla linea principale di un grafico
export const areaGrafico = (id, sopra = false) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" class="graf-area ${sopra ? 'sopra' : ''}"/><stop offset="1" class="graf-area fine ${sopra ? 'sopra' : ''}"/></linearGradient></defs>`;

// Il dettaglio del punto o della barra scelta, uguale in ogni grafico.
// `voci`: [{ nome, valore, colore }] gia' formattate; `valore` puo' mancare.
export const dettaglioGraficoHTML = (titolo, valore = '', voci = []) =>
  `<div class="ed-title">${escapeHtml(titolo)}${valore ? ` · <b class="num">${escapeHtml(valore)}</b>` : ''}</div>${voci.length
    ? `<div class="ed-rows">${voci.map(v => `<span class="ed-item">${v.colore ? `<i style="background:${v.colore}"></i>` : ''}${escapeHtml(v.nome)} <b class="num">${escapeHtml(v.valore)}</b></span>`).join('')}</div>` : ''}`;

// Il tocco, uguale in ogni grafico a linea: un tocco sceglie il punto, trascinando di lato si
// scorre, e la scelta resta. Se il dito sta scorrendo la pagina non cambia nulla: iOS annulla
// il tocco (pointercancel) prima che si alzi il dito.
// `scegli(x)`: posizione orizzontale nelle unita' del viewBox largo `vw`.
export const scorriGrafico = (svg, vw, scegli) => {
  let premuto = false, mosso = false, x0 = 0;
  const vai = (e) => { const r = svg.getBoundingClientRect(); scegli((e.clientX - r.left) / r.width * vw); };
  svg.addEventListener('pointerdown', (e) => { premuto = true; mosso = false; x0 = e.clientX; svg.setPointerCapture?.(e.pointerId); });
  svg.addEventListener('pointermove', (e) => {
    if (!premuto || (!mosso && Math.abs(e.clientX - x0) < 6)) return;   // tremolio del dito
    mosso = true;
    vai(e);
  });
  svg.addEventListener('pointerup', (e) => { if (premuto && !mosso) vai(e); premuto = false; });
  svg.addEventListener('pointercancel', () => { premuto = false; });
};

export const spostaSelezione = (svg, x) => {
  const sel = svg.querySelector('.graf-sel');
  sel.setAttribute('x1', x); sel.setAttribute('x2', x); sel.classList.add('on');
};

// Curva completa del suo riquadro di dettaglio
export const sparklineHTML = (punti, opzioni) => {
  const { svg, dataAttr } = costruisciSparkline(punti, opzioni);
  return `<div class="spark" ${dataAttr}>${svg}</div><div class="ebar-detail"></div>`;
};

// Aggancia il tocco a uno .spark. All'apertura il riquadro mostra l'ultimo punto.
// `fmtValore(v)` formatta il numero (es. fmtEUR).
export const agganciaSparkline = (spark, fmtValore) => {
  if (!spark) return;
  const dati = JSON.parse(spark.dataset.spark);
  const vw = Number(spark.dataset.vw), padX = Number(spark.dataset.padx), sx = Number(spark.dataset.sx);
  const svg = spark.querySelector('svg'), dettaglio = spark.nextElementSibling;
  const mostra = (i) => { dettaglio.innerHTML = dettaglioGraficoHTML(dati[i].l, fmtValore(dati[i].v)); };
  const passo = (vw - sx - padX) / (dati.length - 1);
  scorriGrafico(svg, vw, (x) => {
    const i = Math.max(0, Math.min(dati.length - 1, Math.round((x - sx) / passo)));
    spostaSelezione(svg, sx + i * passo);
    mostra(i);
  });
  mostra(dati.length - 1);
};

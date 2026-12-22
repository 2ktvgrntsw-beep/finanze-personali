// sparkline.js — FONTE UNICA per i grafici sparkline dell'app.
//
// PERCHÉ ESISTE: la logica di costruzione (curva monotona, path area,
// punti, etichette) e di interattività (linea verticale + tooltip che seguono il dito)
// era copincollata in spese.js, patrimonio.js e dettaglioInvestimento.js — ~70 righe
// × 3, con varianti divergenti. Un bug corretto in un file non si propagava agli altri
// (è già successo con la precisione della barra). Qui la logica è UNA, testabile.
//
// Uso:
//   const { svg, dataAttr } = costruisciSparkline(punti, opzioni);
//   // ...inserisci `svg` nel markup, con data-attr `dataAttr` sul contenitore .spark
//   agganciaSparkline(elementoSpark, fmtValore);
//
// `punti`: array di { label, valore }.
// `opzioni`: { vw, vh, padX, padTop, padBot, gradiente, mostraEtichette, mostraDots,
//              coloreLinea, coloreArea, colorePunto, scala }.
// `scala: true`: linee di riferimento a valori tondi, scritti a sinistra (3.92).

import { escapeHtml, tacche, fmtTacca } from './utils.js';

const MARGINE_SCALA = 40;   // spazio a sinistra per i valori della scala

const DEFAULT = {
  vw: 320, vh: 150, padX: 12, padTop: 16, padBot: 30,
  idLinea: 'spkLine', idArea: 'spkArea',
  coloreLinea0: '#2E9BFF', coloreLinea1: '#22E39A',
  coloreArea: 'rgba(46,155,255,.28)',
  colorePunto: '#22E39A',
  larghezzaLinea: 2.4,
  mostraEtichette: true,   // etichette mesi sull'asse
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

// Ritorna { svg, dataAttr } — svg pronto da inserire, dataAttr da mettere sul .spark
// (contiene i dati serializzati e la geometria per l'interattività).
export const costruisciSparkline = (punti, opzioni = {}) => {
  const o = { ...DEFAULT, ...opzioni };
  if (!punti || punti.length < 2) return { svg: '', dataAttr: '' };

  const vals = punti.map(p => p.valore);
  let min = Math.min(...vals), max = Math.max(...vals), linee = null;
  if (o.scala) {
    // il grafico va da una linea tonda all'altra: la curva sta sempre fra due riferimenti
    if (max === min) { const d = Math.abs(max) * 0.1 || 1; max += d; if (min) min -= d; }
    const { passo } = tacche(min, max);
    min = Math.floor(min / passo + 1e-6) * passo; max = Math.ceil(max / passo - 1e-6) * passo;
    linee = { passo, valori: tacche(min, max, (max - min) / passo).valori };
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
    dots = pts.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3" fill="${i === pts.length - 1 ? o.coloreLinea1 : o.coloreLinea0}"/>`).join('');
  } else if (o.mostraUltimoPunto) {
    dots = `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.5" fill="${o.colorePunto}"/>`;
  }

  // etichette: prima (start), metà (middle), ultima (end) — o tutte se poche
  let labels = '';
  if (o.mostraEtichette) {
    const idxs = punti.length <= 6
      ? punti.map((_, i) => i)
      : [0, Math.floor(punti.length / 2), punti.length - 1];
    const ancora = (i) => i === 0 ? 'start' : i === punti.length - 1 ? 'end' : 'middle';
    labels = idxs.map(i => `<text x="${nx(i).toFixed(1)}" y="${o.vh - 8}" text-anchor="${ancora(i)}" class="spark-ax${i === punti.length - 1 ? ' fine' : ''}">${escapeHtml(punti[i].label)}</text>`).join('');
  }

  const scala = !linee ? '' : linee.valori.map(v => {
    const y = ny(v).toFixed(1);
    return `<line x1="${sx}" x2="${o.vw - o.padX}" y1="${y}" y2="${y}" class="spark-riga"/>`
      + `<text x="${sx - 6}" y="${(ny(v) + 4).toFixed(1)}" text-anchor="end" class="spark-ax">${fmtTacca(v, linee.passo)}</text>`;
  }).join('');

  const svg = `<svg viewBox="0 0 ${o.vw} ${o.vh}" preserveAspectRatio="xMidYMid meet">
    <defs>
      <linearGradient id="${o.idLinea}" gradientUnits="userSpaceOnUse" x1="${sx}" y1="0" x2="${o.vw - o.padX}" y2="0"><stop offset="0" stop-color="${o.coloreLinea0}"/><stop offset="1" stop-color="${o.coloreLinea1}"/></linearGradient>
      <linearGradient id="${o.idArea}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${o.coloreArea}"/><stop offset="1" stop-color="rgba(46,155,255,0)"/></linearGradient>
    </defs>
    ${scala}
    <path d="${area}" fill="url(#${o.idArea})"/>
    <path d="${line}" fill="none" stroke="url(#${o.idLinea})" stroke-width="${o.larghezzaLinea}" vector-effect="non-scaling-stroke"/>
    ${dots}
    ${labels}
  </svg>`;

  const dataJson = escapeHtml(JSON.stringify(punti.map(p => ({ l: p.label, v: p.valore }))));
  const dataAttr = `data-spark='${dataJson}' data-vw="${o.vw}" data-padx="${o.padX}" data-sx="${sx}"`;

  return { svg, dataAttr };
};

// Aggancia l'interattività (linea verticale + tooltip che seguono il dito/mouse) a un
// elemento .spark che contiene lo svg, una .spark-vline e una .spark-tip.
// `fmtValore(v)` formatta il numero nel tooltip (es. fmtEUR).
export const agganciaSparkline = (spark, fmtValore) => {
  if (!spark) return;
  let dati;
  try { dati = JSON.parse(spark.dataset.spark); } catch { return; }
  if (!dati || dati.length < 2) return;

  const tip = spark.querySelector('.spark-tip');
  const vline = spark.querySelector('.spark-vline');
  const VW = parseFloat(spark.dataset.vw) || DEFAULT.vw;
  const padX = parseFloat(spark.dataset.padx) || DEFAULT.padX;
  const sx = parseFloat(spark.dataset.sx) || padX;   // margine sinistro (con la scala e' piu' largo)

  // posizione X del punto idx, in % del contenitore (tiene conto del padding del viewBox)
  const puntoPct = (idx) => ((sx + (idx / (dati.length - 1)) * (VW - sx - padX)) / VW) * 100;

  const show = (clientX) => {
    const r = spark.getBoundingClientRect();
    let rel = (clientX - r.left) / r.width;
    rel = Math.max(0, Math.min(1, rel));
    const relInner = (rel * VW - sx) / (VW - sx - padX);
    const idx = Math.max(0, Math.min(dati.length - 1, Math.round(relInner * (dati.length - 1))));
    const o = dati[idx];
    const posPct = puntoPct(idx);
    if (tip) {
      tip.textContent = `${o.l} · ${fmtValore(o.v)}`;
      tip.style.left = posPct + '%';
      // il tip sta ACCANTO alla barra: a destra di norma, a sinistra oltre metà grafico
      tip.classList.toggle('flip', posPct > 55);
      tip.classList.add('on');
    }
    if (vline) { vline.style.left = posPct + '%'; vline.classList.add('on'); }
  };
  const hide = () => { if (tip) tip.classList.remove('on'); if (vline) vline.classList.remove('on'); };

  spark.addEventListener('touchstart', (e) => show(e.touches[0].clientX), { passive: true });
  spark.addEventListener('touchmove', (e) => show(e.touches[0].clientX), { passive: true });
  spark.addEventListener('touchend', hide, { passive: true });
  spark.addEventListener('mousemove', (e) => show(e.clientX));
  spark.addEventListener('mouseleave', hide);
};

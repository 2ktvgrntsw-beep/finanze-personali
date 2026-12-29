// icons.js — Icone dell'app: tutte a linea, griglia 24, un colore solo (currentColor).
// Un'icona = un significato: mai la stessa per due voci diverse.

// Icone categoria a LINEA (Cockpit): stroke coerente, griglia 24, centrate otticamente.
// currentColor per ereditare il colore dal contenitore.
const _svg = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
export const ICONA_MACRO = {
  'Casa': _svg('<path d="M4 11 12 4.5 20 11"/><path d="M6 9.8V19.5h12V9.8"/><path d="M10 19.5V14.5h4v5"/>'),
  'Trasporti': _svg('<path d="M5 11.5 6.6 7A2 2 0 0 1 8.5 5.5h7a2 2 0 0 1 1.9 1.5L19 11.5"/><rect x="4" y="11.5" width="16" height="5" rx="1.5"/><circle cx="8" cy="16.5" r="1.5"/><circle cx="16" cy="16.5" r="1.5"/>'),
  'Tempo Libero': _svg('<path d="M12 3.5 14 8.2 19.2 8.68 15.3 12 16.5 17 12 14.4 7.5 17 8.7 12 4.8 8.68 10 8.2z"/>'),
  'Spese domestiche': _svg('<path d="M6 7h12l-1 12H7z"/><path d="M9 7a3 3 0 0 1 6 0"/>'),
  'Animali Domestici': _svg('<circle cx="8" cy="9" r="1.6"/><circle cx="16" cy="9" r="1.6"/><circle cx="5.5" cy="13" r="1.5"/><circle cx="18.5" cy="13" r="1.5"/><path d="M12 13c-2.5 0-4.5 2-4.5 4a2 2 0 0 0 2 2c1 0 1.5-.5 2.5-.5s1.5.5 2.5.5a2 2 0 0 0 2-2c0-2-2-4-4.5-4z"/>'),
  'Salute': _svg('<path d="M12 19.5C7 16 4 13 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3c0 3.7-3 6.7-8 10.2z"/>'),
  'Abbigliamento': _svg('<path d="M8 4 5 7l2 2 1-1v11h8V8l1 1 2-2-3-3-2 1.5a3 3 0 0 1-4 0z"/>'),
  'Lavoro': _svg('<rect x="4" y="7" width="16" height="12" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7"/><path d="M4 12h16"/>'),
  'Viaggi': _svg('<path d="M20.5 14 13 11.5V5.2a1 1 0 0 0-2 0V11.5L3.5 14v1.7l7.5-2v3.2l-2 1.4v1.3l3-.9 3 .9v-1.3l-2-1.4v-3.2l7.5 2z"/>'),
  'Assicurazioni': _svg('<path d="M12 3 5 6v5c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/><path d="M9 12l2 2 4-4"/>'),
  'Investimenti': _svg('<path d="M4 18V9M9 18V5M14 18v-7M19 18v-4"/>'),
  'Entrate': _svg('<path d="M12 3v18M6 9l6-6 6 6"/><rect x="5" y="14" width="14" height="6" rx="1.5"/>'),
  'Altro': _svg('<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>'),
  'Cibo': _svg('<path d="M7 4v16M4.5 4v4.5a2.5 2.5 0 0 0 5 0V4"/><path d="M17 20V4c-2.2 1-3.5 3.6-3.5 6.5V13H17"/>'),
  'Abbonamenti': _svg('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M10.5 9.2v5.6l4.5-2.8z"/>'),
  'Regali': _svg('<rect x="4" y="9" width="16" height="4" rx="1"/><path d="M5.5 13v7h13v-7M12 9v11"/><path d="M12 9C9 9 7.5 7.8 7.5 6.2S10.8 3.8 12 9c1.2-5.2 4.5-4.4 4.5-2.800S15 9 12 9z"/>'),
  'Sport': _svg('<path d="M8 12h8M5.5 7.500v9M8 6v12M16 6v12M18.5 7.500v9M3.5 10.500v3M20.5 10.500v3"/>'),
  'Istruzione': _svg('<path d="M12 5 2.5 9.5 12 14l9.5-4.500z"/><path d="M6.5 11.500V16c3 2.5 8 2.5 11 0v-4.5"/>'),
  'Famiglia': _svg('<circle cx="8.5" cy="8" r="2.8"/><circle cx="16.5" cy="9.5" r="2.2"/><path d="M3.5 19c0-3.5 2-5.5 5-5.500s5 2 5 5.500M15.5 14.200c3-.2 5 1.5 5 4.8"/>'),
  'Tasse': _svg('<path d="M6 3.500h8L18.5 8v12.500H6z"/><path d="M14 3.500V8h4.500M9.5 17l5.5-5.5"/><circle cx="9.8" cy="12" r=".9"/><circle cx="14.7" cy="16.5" r=".9"/>'),
};
// Nomi diversi per la stessa cosa: la prima parola riconosciuta decide l'icona.
const SINONIMI = [
  [/^(cibo|aliment|spesa|supermercat|ristorant)/, 'Cibo'], [/^abbonament/, 'Abbonamenti'], [/^regal/, 'Regali'],
  [/^(sport|palestra|fitness)/, 'Sport'], [/^(istruzione|scuola|formazione|universit|studi)/, 'Istruzione'],
  [/^(famiglia|figli|bambin)/, 'Famiglia'], [/^(tasse|impost|tribut)/, 'Tasse'],
  [/^(salute|medic|farmac|benessere)/, 'Salute'], [/^(auto|trasport|moto)/, 'Trasporti'],
  [/^(viagg|vacanz)/, 'Viaggi'], [/^(casa|affitto|abitazione)/, 'Casa'], [/^(animal|cane|gatto)/, 'Animali Domestici'],
];
const _macroNota = (nome) => {
  if (ICONA_MACRO[nome]) return nome;
  const n = String(nome || '').trim().toLowerCase();
  const trovato = SINONIMI.find(([re]) => re.test(n));
  return trovato ? trovato[1] : 'Altro';
};
// Tinta (gradi) di ogni gruppo per "un colore per gruppo" (3.96); luce e saturazione le
// decide il tema (--ig-l, --ig-s). Un gruppo sconosciuto ne ha una sua, ricavata dal nome.
const TINTA = {
  'Casa': 210, 'Trasporti': 28, 'Tempo Libero': 275, 'Animali Domestici': 45, 'Salute': 350, 'Abbigliamento': 320,
  'Lavoro': 230, 'Viaggi': 190, 'Assicurazioni': 165, 'Investimenti': 250, 'Entrate': 145, 'Altro': 215, 'Cibo': 15,
  'Abbonamenti': 290, 'Regali': 335, 'Sport': 90, 'Istruzione': 60, 'Famiglia': 305, 'Tasse': 0, 'Spese domestiche': 200,
};
export const tintaMacro = (nome) => {
  const nota = _macroNota(nome);
  if (nota !== 'Altro' || nome === 'Altro') return TINTA[nota];
  return [...String(nome || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
};
export const conTinta = (svg, macro) => svg.replace('<svg ', `<svg class="ig" style="--tinta:${tintaMacro(macro)}" `);
export const iconaMacro = (nome) => conTinta(ICONA_MACRO[_macroNota(nome)], nome);

// Icona per tipo movimento (fallback quando manca la macro)
export const iconaTipo = (tipo) => tipo === 'entrata' ? ICONA_MACRO['Entrate'] : tipo === 'trasferimento' ? ICONA_MACRO['Investimenti'] : ICONA_MACRO['Altro'];

// --- SVG bottom nav (24x24, stroke currentColor) ---
export const NAV_SVG = {
  spese: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v5"/></svg>',
  movimenti: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h10"/></svg>',
  patrimonio: '<svg viewBox="0 0 24 24"><path d="M12 3l9 7v11H3V10z"/><path d="M9 21v-6h6v6"/></svg>',
  ricorrenti: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2"/><path d="M18 4v5h-5M6 20v-5h5"/></svg>',
  analisi: '<svg viewBox="0 0 24 24"><path d="M5 21V10M12 21V4M19 21v-7"/></svg>',
  impostazioni: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
};

// Icone UI di servizio (form inserimento, conti, azioni impostazioni) — stile a linea.
export const UI_SVG = {
  casa: _svg('<path d="M4 11 12 4.5 20 11"/><path d="M6 9.8V19.5h12V9.8"/><path d="M10 19.5V14.5h4v5"/>'),
  risparmio: _svg('<path d="M4 8h16v10H4z"/><path d="M4 8l2-4h12l2 4"/><path d="M9 12h6"/>'),
  aspetto: _svg('<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.500 0 2-1 1.600-2.200-.5-1.500.4-2.800 2-2.800h2.200a2.700 2.700 0 0 0 2.700-2.700C20.5 7.500 16.700 3.500 12 3.500z"/><circle cx="8" cy="10.500" r=".9"/><circle cx="12" cy="7.700" r=".9"/><circle cx="16" cy="10.500" r=".9"/>'),
  piu: _svg('<path d="M12 5v14M5 12h14"/>'),
  matita: _svg('<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>'),
  duplica: _svg('<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M5.5 15.5A2 2 0 0 1 3.5 13.500V5.500a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2"/>'),
  seleziona: _svg('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 12l2.2 2.2L15.5 9.5"/>'),
  cestino: _svg('<path d="M4 7h16M9.500 7V4.500h5V7M6 7l1 13h10l1-13M10 11v5.500M14 11v5.500"/>'),
  lente: _svg('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
  descrizione: _svg('<path d="M4 7h16M4 12h16M4 17h10"/>'),
  conto: _svg('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/>'),
  fulmine: _svg('<path d="M13 2 4.5 13.5H11l-1 8.5L19.5 10H13z"/>'),
  x: _svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  tag: _svg('<path d="M7 7h.01M4 4h7l9 9-7 7-9-9z"/>'),
  importo: _svg('<path d="M18 6.500A7 7 0 1 0 18 17.5"/><path d="M4 10.300h9.500M4 13.700h8"/>'),
  fisco: ICONA_MACRO['Tasse'],
  prestito: _svg('<rect x="3" y="4.5" width="18" height="11" rx="2"/><circle cx="12" cy="10" r="2.3"/><path d="M4 19.500h13M14.5 17l2.5 2.5-2.5 2.5"/>'),
  tagBlocco: _svg('<path d="M4 6h9M4 11h5M4 16h4"/><path d="M14.5 10.5 13 20.5M19 10.5 17.5 20.5M12 13.5h9M11.5 17.5h9"/>'),
  foglio: _svg('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9.300h16M4 14.700h16M10 9.300V20"/>'),
  ripeti: _svg('<path d="M4.5 12a7.5 7.5 0 0 1 13-5M19.5 12a7.5 7.5 0 0 1-13 5"/><path d="M17.5 3.5v3.5H14M6.5 20.5V17h3.5"/>'),
  unaTantum: _svg('<circle cx="12" cy="12" r="8.5"/><path d="M10 9.7 12.500 8v8"/>'),
  hashtag: _svg('<path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/>'),
  calendario: _svg('<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 9h16M8 3v4M16 3v4"/>'),
  backup: _svg('<path d="M12 3v12M8 11l4 4 4-4"/><path d="M4 19h16"/>'),
  ripristina: _svg('<path d="M12 21V9M8 13l4-4 4 4"/><path d="M4 5h16"/>'),
  investimento: _svg('<path d="M4 18V9M9 18V5M14 18v-7M19 18v-4"/>'),
  busta: _svg('<path d="M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3z"/><path d="M9 8h6M9 11.5h6M9 15h3"/>'),
};

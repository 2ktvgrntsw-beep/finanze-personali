# CLAUDE.md — Finanze Personali (PWA)

Guida per chi (umano o agente) modifica questo repository. Leggerla per intero
prima di toccare il codice.

## Cos'è

PWA di finanze personali **offline-first e privata**: nessun server, nessun build
step, nessun bundler, nessun `package.json`. HTML + CSS + moduli ES nativi serviti
come file statici (GitHub Pages, branch `main`, cartella root). Tutti i dati
dell'utente vivono in **IndexedDB** sul dispositivo (uso principale: iPhone,
"Aggiungi a Home"). Lingua del codice, dei commenti e dell'interfaccia: italiano.

Caratteri: solo quelli del telefono (3.87), nessun font scaricato (test).
Dipendenze esterne: solo **SheetJS** (`xlsx 0.18.5`) da cdnjs, per backup/import Excel.
Dalla 3.61 NON è più in `index.html`: si carica solo quando serve con `caricaXlsx()` di
`excelService.js` (URL unico `URL_XLSX`, lo stesso nel service worker, che la mette in cache
all'installazione nella cache `<CACHE_VERSION>-cdn`, stale-while-revalidate). Il parsing dei PDF
(bollette, buste paga) è fatto in casa, senza librerie.

## Architettura

Flusso di avvio (`js/app.js` → `boot()`):

1. `openDB()` — apre/aggiorna IndexedDB (`js/core/db.js`, `DB_VERSION` + dichiarazione
   centralizzata `STORES`; l'upgrade crea solo store/indici mancanti, mai distruttivo).
2. Nessun seed (dalla 3.66): il codice non contiene dati. Su un database vuoto la pagina
   Spese mostra "Ripristina da backup" (`ripristinaDaFile` di `shared.js`, lo stesso di
   Impostazioni) e tutto arriva dal backup dell'utente.
3. `refreshAll()` — carica tutto in memoria in `state` (`js/core/store.js`) e
   ricostruisce gli indici derivati (`_idxMovByMese`, `_idxContoByNome`).
4. Rilevamento perdita dati + eventuale ripristino dal backup automatico interno.
5. Allineamenti idempotenti: conto di default, prestiti → ricorrenze, ricorrenze scadute.
6. Migrazioni una tantum (strumenti, plusvalenze, natura) in `try/catch`: un errore
   non deve impedire l'avvio.
7. Chrome (header + bottom nav), registrazione rotte, `initRouter()`.
8. Backup automatico interno (non bloccante) e registrazione del service worker.

Livelli (dipendenze solo verso il basso):

- **components/** — schermate. Ognuna esporta `renderXxx(root, params)`, scrive
  HTML in `root` e legge da `state` / chiama i service. Niente calcoli di dominio qui.
- **services/** — logica di dominio pura (calcoli, aggregazioni, CRUD). Testabile
  in Node riempiendo `state` a mano, senza IndexedDB.
- **core/** — infrastruttura: DB, stato, router, utility, icone. Nessun dato.

Routing: hash-based, `#/nome?chiave=valore` (`js/core/router.js`).
Navigazione indietro (dalla 3.59): `js/core/navigazione.js` (logica pura) tiene una PILA
per scheda della barra in basso e la tabella `GENITORE` (pagina madre di ogni
sottopagina). Il ‹ mostra "‹ Titolo" della pagina a cui torna e chiama `indietro()` del
router: `history.back()` solo se la voce precedente della cronologia è davvero la
destinazione, altrimenti `location.replace` (mai bloccati, anche aprendo l'app su una
sottopagina). Swipe dal bordo sinistro = indietro in ogni sottopagina; tocco sulla scheda
attiva = sua radice; un'altra scheda si ritrova dove la si era lasciata. **Una nuova
sottopagina va aggiunta a `GENITORE`** (un test lo verifica). Non usare `history.back()`
nei componenti: usare `indietro()`. Rotta sconosciuta
→ `spese`. `_updateChrome()` decide header/nav per ogni rotta (liste
`ROTTE_PRINCIPALI` e `CON_PIU`): una nuova schermata va registrata in
`registraRotte()` in `app.js` e, se serve, aggiunta a quelle liste.

Stili (dalla 3.61): niente nuovi `style="…"` statici nei componenti. Usare le classi di
`css/styles.css` o le utilità `u-*` (sezione "UTILITÀ" in fondo). Un test conta gli stili
inline statici (tetto 200) e uno fallisce se resta una classe CSS definita e mai usata.
Testi ≥ 11px, grafici compresi (test), griglie con `minmax(0,1fr)` e figli flex con
`min-width:0`: la suite Playwright fallisce se una pagina scorre di lato. Il grigio
secondario `--txt-3` deve restare ≥ 4,5:1 di contrasto (test).
Dalla 3.62: testo bianco solo su `--accent-solid` (blu pieno, ≥ 4,5:1; test), mai su
`--accent`. Niente didascalie di spiegazione né suggerimenti "Tocca…" a video (test): etichette
brevi, al massimo una riga. Icone: nelle liste un cerchio tinto senza bordo, dentro card e
moduli icona nuda (niente riquadri dentro riquadri); ogni box ha gli angoli arrotondati.
Promemoria backup: `backupDaFare(giorni)` di `backupService.js` (oltre 14 giorni), usato
sia dall'avviso in Spese sia da Impostazioni.

Scritture su DB: usare `safeWrite(op, messaggio)` di `db.js` per le scritture
avviate dall'utente (una scrittura fallita in silenzio è il bug peggiore).

## Struttura delle cartelle

```
index.html            entry point (carica js/app.js come modulo)
manifest.json         manifest PWA (icone con ?v=216)
service-worker.js     cache offline: CACHE_VERSION + array ASSETS
css/styles.css        tema unico
icons/                icone PWA 192/512
js/app.js             bootstrap, rotte, chrome
js/core/
  db.js               IndexedDB: STORES, DB_VERSION, dbAdd/dbGet/dbAll/dbBulkPut, safeWrite
  store.js            state in memoria, refreshAll, subscribe, indici
  router.js           routing hash, aggiornamento header/nav
  utils.js            formattazione €, date locali (toISO, todayISO, annomese...), uid, toast
  version.js          APP_VERSION (unica fonte di verità della versione)
  icons.js, sparkline.js
  gesti.js            tocco, pressione lunga, trascinamento sulle righe (4.8)
  dichiarazioni.js    calcoli sul 730 (dati da state.fisco), scaglioni IRPEF storici, plafond
  fiscoUfficiale.js   calcoli sulle CU/conguagli (dati da state.fisco)
  fiscoDati.js        store 'fisco' <-> state.fisco e foglio Excel "Fisco" (3.65)
js/services/          logica di dominio (movimenti, conti, patrimonio, prestiti,
                      ricorrenti, bilancio, fisco, natura, strumenti, stipendi,
                      energia, panieri, suggerimenti, backup, excel, pdf*)
js/components/        schermate + shared.js (sheet, conferma, tastierino, riga movimento...)
tests/unit.mjs        test di logica pura in Node
```

Moduli condivisi da riusare prima di scrivere codice nuovo: `core/utils.js`
(formati e date; dalla 3.67 `fmtEUR`/`fmtNum`/`fmtEURint` NON usano Intl, che in
'it-IT' non mette il punto sotto i 10.000: mai `toLocaleString` per i numeri a video), `components/shared.js` (UI comune), e le "fonti uniche" dichiarate
nei service, ad es. `strumentiService.js` (il versato; dalla 3.51 anche la TIPOLOGIA
dello strumento e la categoria dei versamenti, RICAVATA: Investimenti › tipologia ›
nome, mai scelta a mano; `allineaClassificazione` la riallinea a ogni avvio. La macro
`MACRO_INVESTIMENTI` non compare nel selettore di categoria ed è di sola lettura
nell'elenco Categorie: gli investimenti si gestiscono solo dagli strumenti),
`attribuzioneInvestimenti.js` (attribuzione dei trasferimenti di investimento),
`naturaService.js` (bisogni/desideri), `bilancioService.js` (tasso di risparmio),
`ritmoService.js` (ritmo di spesa del mese e dell'anno: grafico e percentuale della
pagina Spese), `eUnaTantum` in `movimentiService.js` (unica regola per le spese/entrate
straordinarie col tag 'una tantum': restano nei totali, escono dal "solito").
`tagService.js` (tag: salvati per NOME su ogni movimento e ricorrenza, lo store 'tag'
è solo anagrafica; rinomina/unione/eliminazione passano da qui e riscrivono tutti i
record che li portano; 'una tantum' non si rinomina). Dalla 3.72 i tag hanno UNA pagina,
Analisi › Tag (Altro › Tag ci porta con `apriAnalisiTag()`): elenco con speso e periodo
(`elencoTag`), "Viaggi a confronto" (`viaggiAConfronto`: tag con almeno meta' delle spese in
Viaggi, 4 voci colorate + Altro) e nel dettaglio la scheda "Rinomina o elimina"
(`apriGestioneTag` di components/tag.js). Non esiste piu' la rotta `#/tag`.
`kpiService.js` (dalla 3.58: la card "Andamento" di Analisi e la sua pagina `#/andamento?voce=`.
Sempre sull'ANNO SOLARE: l'anno in corso da gennaio a oggi contro lo STESSO TRATTO dell'anno
prima, mai i 12 mesi mobili. Quattro voci: risparmio libero = (entrate − spese − capitale del
mutuo) / entrate, una tantum fuori da ENTRAMBI i lati, obiettivo 20%; desideri sulle entrate
contro il tetto; mesi di emergenza = liquidità + Salvadanaio + investimenti SENZA fondo pensione
/ mese tipico (rata del mutuo intera), obiettivo 6; investito = versato senza fondo / 12 mesi
tipici (versato, non valore di mercato); dalla 3.70 la sua pagina mostra anche, solo come
informazione, lo stesso rapporto CON il fondo (`conFondo`, `versatoFondoA` di fondoPensioneService). Risparmio marginale scartato: troppo rumoroso. Dalla 3.63 gli
obiettivi si cambiano dalla pagina della voce (`impostaObiettivo`; predefiniti 20% e 6 mesi,
investito senza obiettivo finché non lo si imposta): vivono nello store 'natura' con chiavi
`__obiettivo…`, come il tetto dei desideri (che resta l'unica fonte di quel valore). Le
fotografie passate della liquidità sono stime all'indietro (serieStoricoPatrimonio): una stima
negativa non si mostra. Le una tantum si segnano con l'interruttore "Una tantum" della scheda del movimento
(`conUnaTantum`, nessuna soglia né candidati automatici); `unaTantumAnno` e la pagina
`#/una-tantum?anno=` le mostrano per anno (risparmio libero senza/contandole) e le tolgono.
Si appoggia a `bilancioTra(da, a)` di bilancioService, che condivide
l'accumulo con `bilancioAnnuale`: niente seconda copia della logica del mutuo).
Fisco (3.67): la home Fisco ha UNA tabella per anno d'imposta (`storicoFiscale`:
trattenuto in busta, dovuto secondo il 730, rimborso); Dichiarazioni mostra un 730 alla
volta nell'ordine del modello (`prospetto730` di fiscoService, rotta
`#/fisco-dichiarazioni?anno=`). Il rimborso di un 730 ha una fonte sola, `rimborsoDi(anno)`
di stipendiService (previsto, arrivato in busta, in arrivo): il rimborso in busta non è il
credito IRPEF, la differenza sono addizionali e acconti.
Prossimo 730 (3.68): `stima730(anno)` di fiscoService stima il credito dell'anno senza 730
dalle buste (mesi mancanti dalla media, tredicesima a parte se l'anno prima era a parte;
null se una busta non ha l'imponibile). Oneri al 19% (spese mediche, interessi del mutuo)
esclusi APPOSTA: l'utente non li porta in detrazione. `fondoEntroDicembre(anno)`: quanto
si può ancora versare al fondo e dedurre entro il 31/12 e l'IRPEF risparmiata
(`risparmioDeduzione`). Il recupero "prima occupazione" vale solo dal 6° al 25° anno di
adesione (`plafondPrimaOccupazione`).
Deduzione del fondo pensione (3.69): UNA pagina, `#/deduzione` (figlia del Fisco), l'unica
con la barra del tetto (test). Il Fisco ha la card d'ingresso sempre visibile; Stipendi ›
Fondo pensione parla solo di soldi versati e ha una riga "Deduzione fiscale ›".
Confronto con l'anno prima (3.71): UNA regola, `confrontoAnnoPrima(filtro, anno)` di
movimentiService. L'anno in corso contro lo STESSO TRATTO dell'anno prima (fino allo stesso
giorno); niente percentuale se uno dei due anni e' incompleto (`annoIncompleto`, il primo
anno partito dopo gennaio). La usano Analisi (Anno, Categoria), i panieri e lo storico KPI.
Anni futuri (movimenti gia' datati): `eAnnoFuturo` di movimentiService; Bilancio, Analisi
(Anno, Categoria) e panieri si fermano all'anno in corso (3.74).
Righe dei movimenti (3.75): `partiSottotitolo`/`sottotitoloMovimento` di movimentiService,
unica regola per la seconda riga (categoria › sottocategoria, conto solo se non e' il
`contoPrincipale()` di contiService; trasferimenti "da → a").
Conti e Investimenti (3.76): la pagina Conti (`#/conti`) elenca solo i conti con saldo, quelli a
zero in una riga chiusa (`dividiContiPerSaldo`); gli strumenti NON compaiono li': si creano solo
col "+" in alto della pagina Investimenti (`apriNuovoStrumento` di dettaglioInvestimento).
Patrimonio (3.77): niente bottoni "Sezioni" in fondo; i debiti portano a Mutuo/Finanziamenti,
il gruppo Investimenti ha la riga "Tutti gli investimenti", Conti si apre da Altro.
Ricorrenti (3.78): `infoRicorrenza` (prossima data, "rata n di N" dal piano del prestito o
dalle occorrenze, data di fine) e `costoAnnuoAbbonamenti` (spese ricorrenti senza rate dei
prestiti) di ricorrentiService; date brevi `fmtGiornoMese`/`fmtMeseAnno` di utils.
Mutuo (3.79): `interessiPrestito` (pagati / da pagare) e `simulaEstinzione` (estinzione oggi a
rata invariata: interessi risparmiati, mesi in meno, nuova fine) di prestitiService; la
simulazione non salva nulla.
Analisi (3.81): le schede (Categorie · Anni · Tag · Panieri · Confronta) stanno in una barra
sotto l'header (`barraSchedeHTML` di shared.js, dalla 3.88 anche Spese e Movimenti: Settimana · Mese · Anno), mai nell'header. Confronta: `confrontoAbitudini` di
confrontoService (per categoria totale, volte, media e `motivoCambio`; composizione per macro
con `COLORI_PANIERE`; bisogni/desideri da `vociTra`), periodi da `periodiConfronto` (anni
tagliati allo stesso giorno se uno e' l'anno in corso, 12 mesi, mese); una tantum fuori.
Numeri (3.82): confronti di energia e stipendi a PARITA' DI MESI (`variazioneAnno`), con
`deltaKpiHTML` di shared.js per colore e segno; le bollette sono ripartite sui mesi che coprono
(`_mesiEnergia` di energiaService: anno, confronti e grafici partono da li'); prezzi €/kWh a
tre decimali; singolare/plurale SEMPRE con `conta(n, uno, molti)` di utils (test). I movimenti
gia' datati nel futuro restano nei saldi (scelta dell'utente); lo storico del patrimonio si
ferma al mese in corso.
Grafici (3.83): testi mai sotto gli 11px, neanche nei grafici; importi che non ci stanno passano da
`fmtCorto` ("2,4k"). `_barreImpilate` (energia.js) si apre sull'ultima barra; `_mappaMesi` e'
l'unica mappa mese × anno (Energia, Stipendi: tocco = valore esatto); `_barreAnni` (analisi.js)
per le barre per anno. Sparkline: curva monotona (mai gobbe che nei dati non ci sono) e
`scala: true` per le linee di riferimento. Colori delle voci di costo in `VOCI_COSTO`, unica tabella.
Uso col dito (3.84): titolo in ogni pagina (`_updateChrome`); il "+" solo nelle rotte di `CON_PIU`
(router.js), una pagina nuova non lo ha; ogni comando piccolo ha una zona di tocco allargata
(`::after`, in fondo a styles.css): i nuovi vanno aggiunti a quella lista. Campi a 16px o piu'
(sotto, iOS ingrandisce la pagina da solo). `apriSheet` si chiude da se' al cambio di pagina.
Movimenti per anno: raggruppati per mese, righe disegnate solo nei mesi aperti; Cerca mostra
100 righe per volta.
Icone (3.85): `core/icons.js`, tutte a linea; un'icona = un significato (test: nessun disegno
ripetuto). `iconaMacro(nome)` riconosce anche i nomi simili (`SINONIMI`), altrimenti tre puntini.
Scritte (3.86): negativi col meno vero "−" e variazioni SEMPRE da `fmtVar` di utils (test);
`fmtEUR0` ha lo spazio prima di €. Testi fissi sotto gli 80 caratteri (test). Il tetto dei desideri si
cambia da una scheda sola, `apriObiettivo` di andamento.js. Dettaglio busta: ogni voce una volta sola.
Mappa dei consumi (3.89): `coloreConsumo` di energia.js, verde (basso) → giallo → rosso (alto) con
testo scuro. Una riga con il dettaglio sotto va in `.riga-doppia` (la linea sta sotto a entrambe).
Stipendio (3.90): a video sempre e solo lo stipendio PRIMA degli addebiti in busta
(`nettoGuadagnato`), con `trattenuteVere` al posto delle trattenute del cedolino: l'utente registra
gli addebiti (auto, mensa) come spese. Gli addebiti compaiono solo nel dettaglio della busta.
Campi (3.91): OGNI campo a 16px o piu' (regola di base su `input,select,textarea`; l'e2e misura quelli
veri di ogni pagina). Scelta categoria: griglia `.cat-grid.compatta.tre`, i nomi non escono (e2e).
Linee di riferimento (3.92): in TUTTI i grafici a valori tondi, da `scalaTonda`/`fmtTacca` di utils:
l'ultima linea sta sempre sopra ai dati (3.93)
(sparkline con `scala: true`, `grigliaBarreHTML` di shared per le barre, KPI, ritmo); mai un'altra regola.
Grafici uguali (3.94): il DETTAGLIO sta sempre nel riquadro fisso sotto (`.ebar-detail`, scritto solo da
`dettaglioGraficoHTML` di core/sparkline.js), si apre sull'ultimo dato e resta su quello scelto: mai
finestrelle sopra ai dati (test). Tocco delle curve da `scorriGrafico`, curva + riquadro da `sparklineHTML`.
Colori in styles.css (`.graf-linea`, `.graf-punto`, `.graf-sel`): blu, arancione solo sopra il solito.
Il rimborso del 730 NON si somma allo stipendio: sta solo nel Fisco (tolta "Cassa reale").
Categorie (3.95): `grigliaCategorieHTML` di shared.js, l'unica griglia di icone (scelta, Analisi, gestione).
Gestione: `#/categorie` (griglia + "Nuova") e `#/categorie?macro=` (categorie con sottocategorie in vista,
una scheda sola per aggiungere/modificare). Rinomine e spostamenti toccano anche panieri
(`panieriAggiornati`) e suggerimenti; eliminare l'ultima voce non elimina il gruppo (`righeDaTenere`).
Temi e Aspetto (3.96): pagina `#/aspetto` (Altro › Aspetto), scelte in `aspettoService.js` (chiave
`__aspetto` dello store 'natura', quindi nel backup; copia in localStorage per `aspettoAvvio.js`, lo script
classico che colora la pagina prima del primo disegno). Tre temi (Notte, Rame, Giorno; dalla 4.1 tolti Carta e Ametista, chi li aveva torna a Notte): blocchi `[data-tema=…]` in cima a
styles.css, che ridefiniscono SOLO variabili di Notte. MAI un colore scritto a mano fuori da li' (test):
trasparenze con `rgb(var(--accent-rgb)/.2)`, voci dei grafici con `--g-*` (anche nei JS), datori e palette
dei panieri fissi. Ogni testo ≥ 4,5:1 in ogni tema (test). `--fascia`: nei temi chiari l'orologio di iOS
resta bianco, dietro c'e' una fascia piena. Icone nelle righe neutre: il colore lo porta l'importo; azzurro
nei titoletti solo se si toccano. `tintaMacro` di icons.js: tinta del gruppo per "un colore per gruppo".
Icone di categorie (3.97): nelle pagine SEMPRE `iconaCategoria(macro, cat, sub)` di iconeService (test):
scelta a mano (campo `icona` della riga in 'categorie', segue rinomine, backup ed Excel) > proposta dal
nome > quella della categoria > generica. Catalogo in `core/iconeCategorie.js` (disegni Lucide, licenza ISC
da lasciare in testa): aggiungere voci, mai rinominare le chiavi (sono nei dati).
Confronta rifatta (3.98), da 2 a 4 anni (3.99): i service ricevono l'ELENCO dei periodi (dal piu' vecchio) e
rispondono con un valore per periodo: `riepilogoConfronto` (entrate, spese, resto), `confrontoAbitudini(periodi,
tipo)` (`salite`/`scese` dal primo all'ultimo, `oscillanti` = "Su e giù"), `mesiConfronto` (solo due anni),
`dettaglioConfronto`. Differenza e grafico dei mesi solo con due periodi; `cambiaAnno` tiene i limiti.
Analisi › sottocategoria (`sub=` nell'indirizzo) ha la sua pagina: grafico degli anni e ultimi movimenti.
Versione 4.0. Ripristini in UNA transazione (`dbSostituisci` di db.js): mai svuotare uno store alla volta.
Il promemoria lo spegne solo il backup completo (`registraBackupFatto`), mai l'Excel. Nuovo giorno: tornando
in primo piano in un'altra data l'app riparte (`seguiNuovoGiorno` di app.js), non con un modulo o una scheda
aperti; un nuovo modulo va in `ROTTE_MODULO`. Spese datate dopo oggi: nei saldi si', nelle analisi per anno
e nei panieri no (`eDopoOggi`). Colonne per anno: `colonneAnniHTML` di shared.js (Andamento, Bilancio,
Bisogni). Elenchi lunghi: `gruppiHTML`/`agganciaGruppi` di shared.js (mesi, anni di buste e bollette).
Numeri interi che devono sommare al totale: `partiIntere` di utils. Voci senza nome: `SENZA` di movimentiService.
Confronta a gennaio parte dagli ultimi due anni completi (`anniPredefiniti`).
Barra sospesa (4.2): `.dock` = barra a sole icone (nome in `aria-label`) + `#btn-add`, che non sta piu' in testata.
Niente animazioni fra le pagine (provate nella 4.2, su iPhone scattavano: tolte). Tornando indietro si riparte dal
punto di scorrimento lasciato (`_altezze` del router).
Vetro (4.3): `--vetro` da 0 (pieno) a 1 (liquido), cursore in Aspetto (`vetro` di aspettoService). Tutto nella sezione
VETRO di styles.css: sfocatura solo su testata, schede, barra e fogli, mai sulle card. Nei grafici per anno l'ordine e'
barre, tratteggio dell'obiettivo, valori (test).
Filtri di Cerca (4.4): un bottone per filtro col valore in vista (`vociFiltro` di filtriService, unica fonte di
etichette, periodi pronti e lettura degli importi) e una scheda ciascuno (`_SCHEDE` di ricerca.js). Il conto vale
in partenza e in arrivo.
Testata (4.5, 4.6): le sei pagine della barra in basso, alla radice, non hanno la riga del titolo:
classe `senza-testata` sul body, che azzera `--testata`. Cio' che sta fisso in alto usa `var(--testata)`, mai 50px.
La lente di Cerca sta nella riga del periodo di Movimenti, il filtro di Patrimonio nella sua card.
Modifica in blocco (4.7): scheda di selezioneMultipla.js, con il valore di adesso su ogni riga (`riepilogoSelezione`).
Una regola sola per cosa si puo' cambiare, `patchAmmessa`/`applicaPatch` di movimentiService: un trasferimento ha SEMPRE
due conti, categoria e tipo di un investimento vengono dallo strumento. Scelte da un elenco: `apriElenco` di shared.js.
Dito sulle righe (4.8): `gestiRiga` di core/gesti.js, unica per Movimenti e Cerca. La pressione lunga vale solo col dito
fermo (500 ms, 10 px in ogni direzione, mai mentre la pagina scorre). In selezione la barra prende il posto della riga
del periodo e la lista non si sposta: mai aggiungere righe sopra a una lista mentre la si tocca.
Menu della pressione lunga (4.9): `apriMenuRiga` di components/menuRiga.js, uno per Movimenti e Cerca (Modifica, Categoria,
Duplica, Una tantum, Seleziona, Elimina). Duplica = `#/nuovo?copia=id`. Eliminare un movimento: `eliminaMovimento` di shared.js.
Scelta della categoria: `apriSelettoreCategoria(onSelect, attuale)`, un livello per volta; passare SEMPRE la categoria di adesso.
Panieri (3.73): scheda "Panieri" di Analisi (Categoria · Anno · Tag · Panieri).
`analisiPaniere(voci)` di panieriService: anni fino a oggi, primo anno incompleto senza %,
confronto SENZA una tantum (che hanno un segmento loro), 4 voci colorate + Altro
(`COLORI_PANIERE`, mai tinte generate); `vociPaniereAnno` per la tabella delle voci.
"Elimina" sta dentro la scheda di modifica.
`fondoPensioneService.js` (il conto investimenti segnato `fondoPensione: true` vale i
contributi delle buste fino a oggi + i versamenti volontari; calcolato, mai copiato.
Fuori dal patrimonio liquido: pseudo-tipo 'previdenza' negli esclusi. Lo storico del
patrimonio toglie, mese per mese, i contributi non ancora versati).

## Comandi

Avviare l'app in locale (serve HTTP: i moduli ES non funzionano da `file://`):

```bash
python3 -m http.server 8000
```

poi aprire `http://localhost:8000/`. Attenzione al service worker in cache-first:
durante lo sviluppo usare una finestra anonima o "Bypass for network" nei DevTools,
altrimenti si vede il codice vecchio.

Test di logica pura (versioni, date, fisco, bilancio, ammortamenti, asset SW):

```bash
node tests/unit.mjs
```

Collaudo Playwright nel browser vero (~10 s, nessuna installazione: usa la
libreria `playwright` e il Chromium già presenti; non eseguire `playwright install`):

```bash
node tests/e2e.mjs
```

Lo script avvia da sé un server statico sulla radice del repo, apre l'app su un
profilo pulito (viewport iPhone, fuso Europe/Rome) con internet bloccato e
verifica:
- ogni file in `ASSETS` del service worker risponde 200;
- il primo avvio parte VUOTO, propone "Ripristina da backup" e ogni schermata si apre
  anche senza dati;
- il ripristino dal benvenuto del backup di prova carica movimenti, buste paga,
  bollette, consumi e conti senza errori JavaScript;
- il secondo avvio non duplica nessun record (migrazioni idempotenti);
- ogni rotta registrata in `app.js` si apre senza eccezioni, senza schermata
  vuota e senza `NaN`/`undefined` a video (le schermate di dettaglio ricevono id
  presi dai dati di prova);
- con il service worker attivo l'app riparte senza rete.

Rotte e asset sono letti dai sorgenti: una nuova schermata registrata in
`registraRotte()` viene collaudata automaticamente. Se richiede parametri,
aggiungerli alla tabella `PARAMETRI` in `tests/e2e.mjs`.

Dati di prova: `tests/fixture/backupProva.mjs` genera un backup JSON INVENTATO (seme fisso,
sempre uguale; datori "Alfa Spa"/"Beta Srl", conti, PAC, mutuo, prestito, bollette, 730
2022-2025 coerenti con le buste). Unit ed e2e partono da lì: **mai dati veri nei test**,
né nomi né importi (il repository è pubblico).

Prima di ogni consegna devono passare **entrambi**: `node tests/unit.mjs` e la
suite Playwright.

## Regole di rilascio

1. **Versione sempre allineata.** A ogni consegna incrementare INSIEME
   `APP_VERSION` in `js/core/version.js` (es. `'3.43'`) e `CACHE_VERSION` in
   `service-worker.js` (es. `'finanze-v3.43.0'`). Se non cambia `CACHE_VERSION` i
   telefoni continuano a servire il codice vecchio dalla cache e il rilascio
   "non avviene". Il primo test di `tests/unit.mjs` verifica la coerenza.
   Il bump serve quando cambia qualcosa che arriva sul telefono (file in `ASSETS`);
   una consegna che tocca solo test o documentazione non lo richiede.

2. **Ogni nuovo file va in `ASSETS`.** Qualsiasi nuovo file servito (JS, CSS, dati,
   icone) va aggiunto all'array `ASSETS` di `service-worker.js`, altrimenti offline
   l'app si rompe. Se si rinomina o elimina un file, aggiornare anche `ASSETS`.

3. **Niente logica di business duplicata.** Se un calcolo serve in due punti, va
   estratto in un modulo condiviso (un service in `js/services/` o `core/utils.js`)
   e importato da entrambi. I componenti non ricalcolano ciò che un service già
   calcola. Prima di scrivere una funzione, cercare se esiste già.

4. **Migrazione dei dati basata su fingerprint (impronta).** Dalla 3.66 nessun dato
   arriva col codice: **non aggiungere dati personali nel codice** (vanno nel backup).
   Se un giorno servissero dati di app (pubblici) da far arrivare anche ai dispositivi
   che li hanno già, un flag "già fatto" in `meta` NON basta: l'aggiornamento non
   arriverebbe mai. Schema da seguire (era quello dei vecchi seed di buste e bollette,
   tolti nella 3.66):
   - calcolare un'impronta del contenuto atteso (es. numero record + somme dei campi
     chiave) che cambia da sola quando cambiano i dati seed;
   - a ogni avvio confrontarla con l'impronta dei dati presenti; se differisce,
     riallineare con un unico `dbBulkPut` e solo DOPO eliminare i record obsoleti
     (mai uno stato con lo store vuoto);
   - i record corretti a mano dall'utente (`manuale: true`, o `origine: 'manuale'`
     per le bollette) escono da entrambi i lati del confronto e non vengono mai
     sovrascritti;
   - i record del seed cancellati dall'utente vanno ricordati (lista in `meta`, vedi
     `registraBollettaCancellata`), altrimenti il seed li fa ricomparire;
   - salvare l'impronta in `meta`; tenere la decisione in una funzione pura
     (come `pianoSeed`) e coprirla con test in `tests/unit.mjs`.

   **Prima chiedersi di chi è il dato.** L'impronta vale solo per i dati che
   restano *dell'app*. NON va usata per
   i dati che dopo il primo caricamento sono diventati *dell'utente*, che li
   modifica, cancella e riclassifica: i movimenti, gli strumenti
   di investimento e la classificazione bisogni/desideri. Lì l'impronta riporterebbe
   in vita record cancellati e annullerebbe le correzioni. Per loro: flag "una
   tantum" per la sistemazione iniziale e, se un giorno serve correggere un dato,
   una **correzione mirata** (per id, una volta sola, con il suo flag e il suo test).
   Per cambi di schema IndexedDB: incrementare `DB_VERSION` e aggiungere lo store
   in `STORES` (l'upgrade è additivo) e, se serve, in `refreshAll()`/`state` e nel
   backup/export.

5. **Mai push su `main`.** Lavorare sempre su un branch dedicato e consegnare
   aprendo una pull request verso `main`: il merge lo fa l'utente.

6. **Un commit per consegna, test verdi prima di consegnare.** Ogni consegna è un
   singolo commit che contiene modifiche + bump di versione. Non consegnare con
   `node tests/unit.mjs` o la suite Playwright in rosso. Per ogni bug corretto
   aggiungere un test di regressione.

7. **Note di consegna chiare.** Ogni consegna ha note (nel messaggio di commit e
   nel riepilogo all'utente) con: versione, cosa cambia per l'utente, e per **ogni
   bug corretto la causa** (perché succedeva, non solo il sintomo) e come è stato
   risolto. Esempio: "Le rate del mutuo finivano nel mese precedente: `toISOString()`
   converte in UTC e in Italia la mezzanotte locale cade nel giorno prima. Ora le
   date passano da `toISO()` (giorno locale)."

## Piano privacy in sospeso

`docs/piano-privacy.md`: togliere i dati personali dal repository pubblico ("tutto su
backup"), in tre passi ordinati. Da eseguire solo quando l'utente lo chiede.
Passo 1 fatto nella 3.65: 730, CU e interventi in detrazione sono nello store `fisco`
(nel backup JSON ed Excel); non leggerli mai da costanti nel codice.
Passo 2 fatto nella 3.66: tolti storico, seed e dati seed; datori (`datori()`), anno di
adesione al fondo (`annoAdesione()`) e colori si ricavano dai dati. Manca il passo 3
(ricreare il repository per ripulire la cronologia), solo su richiesta.

## Trappole note

- **Date:** mai `toISOString().slice(...)` per costruire date (fuso UTC → giorno
  sbagliato). Usare `toISO`, `todayISO`, `toAnnomese` di `core/utils.js`. Un test
  scansiona i sorgenti e fallisce se ricompare.
- **Backup Excel simmetrico:** tutto ciò che si esporta deve potersi reimportare
  (`excelService.js`). Un nuovo store/campo va gestito in export e import.
  Dalla 4.0 l'Excel porta TUTTI gli store di `STORE_DATI`: `fogliBackup(dati)` e `datiDaFogli(leggi)` sono
  funzioni pure e un test pretende il giro identico. Un campo nuovo non richiede nulla: se non ha una colonna
  leggibile (`COPERTI`) viaggia da solo nelle colonne grezze; uno store nuovo va in `FOGLI_GREZZI`.
- **Il backup non include i flag di `meta`:** dopo un ripristino le migrazioni
  devono basarsi sui dati (impronta), non sui flag. Un flag "fatto" resta acceso
  dal primo avvio anche quando il ripristino riporta dati vecchi: è successo con le
  tipologie degli strumenti (3.51), trovato solo provando con un backup vero.
- **Scaglioni IRPEF storici:** ogni anno usa i suoi (`scaglioniDi(anno)`; dal 2026 il
  secondo è al 33%). Unica tabella: `aliquotaMarginale` e `irpefPerScaglioni` di
  `dichiarazioni.js`, mai una copia nei service. Detrazione lavoro dipendente:
  `detrazioneLavoroDipendente(reddito, anno)`.
- **Buste paga: una per (anno, mese, datore, tipo).** La tredicesima pagata con un
  cedolino a parte ("Dicembre AGG.") è una busta sua: `tipo: 'tredicesima'`, id
  `…-13` (`idBusta`, `eTredicesima` in `stipendiService.js`), vale una mensilità. Quella
  pagata dentro la busta del mese resta `tredicesima_inclusa`. Tredicesima parziale:
  `frazione_mensilita` dalle ore (ore su 173 = dodicesimi); ratei di 13ª nella busta di
  cessazione: `quota_tredicesima`. `mensilitaDi` ne tiene conto. Il lettore PDF legge gli
  importi senza segno (`numIt`): i conguagli negativi vanno letti con `sommaConSegno`.
  Conguaglio di dicembre (4.11): IRPEF del mese e totale trattenute possono essere NEGATIVI (soldi che tornano);
  `conguaglio_irpef` e' gia' compreso in `irpef_netta`. Restano nello stipendio, a differenza del rimborso 730.
  Ordine degli elenchi: solo `stipendiOrdinati` (4.12), la busta di dicembre prima della sua tredicesima.
- **Mai file di due versioni insieme (4.10):** GitHub Pages li dichiara validi 10 minuti e il telefono li ricorda.
  `scaricaTutto` del service worker li prende sempre dalla rete e installa tutto o niente; `salvagente.js` ripara la
  cache se i moduli non si caricano. Non tornare a `cache.addAll`.
- **Cache del service worker:** cache-first sugli asset locali; senza bump di
  `CACHE_VERSION` nessuna modifica arriva sul telefono.

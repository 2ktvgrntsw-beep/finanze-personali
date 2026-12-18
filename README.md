# Finanze Personali (PWA)

App di gestione delle finanze personali, **offline-first** e **privata**: tutti i dati
restano sul tuo dispositivo (IndexedDB), nessun account, nessun server, nessun cloud.

## Caratteristiche
- **Spese** per categoria con drill-down a 3 livelli (macro → categoria → sottocategoria → movimenti)
- **Inserimento rapido** a icone con tastierino, suggerimenti automatici e ricorrenza inline
- **Patrimonio**: conti, investimenti, mutuo e finanziamenti; patrimonio netto e composizione
- **Trasferimenti/PAC** distinti dalle spese, con indicatore "investito/accantonato"
- **Ricorrenti e regole automatiche** (accantonamenti a soglia o fissi)
- **Analisi**: confronto anni, grafici per tag, investito nel tempo
- **Ricerca** full-text con totale aggregato
- **Tag** con applicazione in blocco (retroattiva)
- **Backup/ripristino Excel** per recovery

## Come pubblicare su GitHub Pages
1. Crea un repository su GitHub e carica tutti i file di questa cartella.
2. Vai in **Settings → Pages** e imposta la fonte sul branch `main`, cartella `/root`.
3. Attendi qualche minuto: l'app sarà disponibile all'indirizzo indicato.

## Come installare su iPhone
1. Apri l'indirizzo dell'app in **Safari**.
2. Tocca **Condividi → Aggiungi a Home**.
3. Apri l'app dall'icona: funziona a schermo intero e offline.

## Aggiornamenti — procedura di rilascio

**Regola d'oro (imparata a caro prezzo):** ogni versione consegnata DEVE avere un
numero nuovo, altrimenti i telefoni continuano a servire il codice vecchio dalla cache.

1. Incrementa `APP_VERSION` in `js/core/version.js`
2. Incrementa `CACHE_VERSION` in `service-worker.js` (stesso numero)
3. Esegui i test: `node tests/unit.mjs` (il primo test verifica proprio la coerenza versioni) e `node tests/e2e.mjs`
4. Carica su GitHub; sull'iPhone chiudi e riapri l'app
5. Verifica in Impostazioni che compaia il numero nuovo

## Test

- `node tests/unit.mjs` — logica pura (piani di ammortamento, date, coerenza versioni, asset SW)
- `tests/fixture/backupProva.mjs` — backup di prova con dati inventati, usato da entrambi i test
- `node tests/e2e.mjs` — browser reale con Playwright (asset del service worker, avvio a vuoto, ripristino del backup di prova, nessun doppione al secondo avvio, tutte le schermate, funzionamento offline)

## Struttura
- `js/core/` — database, stato, router, utility
- `js/services/` — logica (movimenti, conti, patrimonio, prestiti, ricorrenti, Excel)
- `js/components/` — schermate (spese, patrimonio, inserimento, analisi, ...)
- `css/styles.css` — tema

La versione corrente è in `js/core/version.js` (visibile in Impostazioni).

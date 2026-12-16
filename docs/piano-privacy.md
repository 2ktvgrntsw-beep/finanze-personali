# Piano privacy — "tutto su backup" (DA FARE, approvato in linea di principio)

Obiettivo: nel repository pubblico nessun dato personale. L'app parte vuota e ogni
dato arriva solo dal file di backup dell'utente. Da eseguire SOLO su richiesta esplicita
dell'utente, un passo alla volta, nell'ordine.

## Dati personali oggi nel codice
- `data/storico.js` — tutti i movimenti (seed iniziale).
- `js/core/stipendiSeedData.js` — buste paga (datori, importi).
- `js/core/bolletteSeedData.js`, `js/core/consumiMensiliSeedData.js` — bollette e consumi.
- `js/core/dichiarazioni.js` (730 per anno) e `js/core/fiscoUfficiale.js` (CU) — costanti
  nel codice, NON nel backup. Gli scaglioni IRPEF e i plafond sono dati pubblici: restano.
- Test in `tests/unit.mjs` che usano cifre vere.

## Passo 1 — nessuna perdita (versione A)
- Nuovo store (es. `fisco`) con 730 e CU; migrazione che lo riempie dalle costanti attuali;
  `stipendiService`/`fiscoService` leggono dallo store.
- Lo store entra nel backup JSON ed Excel (export + import, simmetrico).
- L'utente aggiorna l'iPhone e fa un BACKUP COMPLETO, da conservare (es. iCloud Drive).

## Passo 2 — codice senza dati (versione B)
- Eliminare i file di dati personali e le relative voci di `ASSETS`.
- Togliere le chiamate ai seed SENZA svuotare i seed: un seed vuoto con la logica a
  impronta cancellerebbe i record sul telefono. I dati già sul telefono non si toccano.
- Primo avvio a database vuoto: l'app propone "Ripristina da backup".
- Test unitari ed e2e su un backup di prova con dati INVENTATI (fixture in `tests/`).

## Passo 3 — pulizia della storia (irreversibile)
- Togliere i file non basta: restano nella cronologia git e nei riferimenti delle PR.
- Soluzione: l'utente scarica il backup, poi cancella il repository da GitHub
  (Settings › Delete) e lo ricrea con LO STESSO NOME; si pubblica un solo commit pulito
  e si riattiva GitHub Pages. Stesso nome = stesso indirizzo = l'app e IndexedDB
  sull'iPhone restano dove sono.
- Ciò che è già stato scaricato da terzi in passato non è recuperabile.

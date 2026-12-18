# Piano privacy — "tutto su backup" (passi 1 e 2 fatti, manca il 3)

Obiettivo: nel repository pubblico nessun dato personale. L'app parte vuota e ogni
dato arriva solo dal file di backup dell'utente. Da eseguire SOLO su richiesta esplicita
dell'utente, un passo alla volta, nell'ordine.

## Dati personali che erano nel codice (tolti nella 3.66)
- `data/storico.js` — tutti i movimenti (seed iniziale).
- `js/core/stipendiSeedData.js` — buste paga (datori, importi).
- `js/core/bolletteSeedData.js`, `js/core/consumiMensiliSeedData.js` — bollette e consumi.
- `js/core/fiscoSeedData.js` — 730, CU/conguagli e interventi in detrazione. Dalla 3.65
  serve solo alla prima copia nello store `fisco` (via `seedFisco.js`); l'app legge lo
  store, che e' nel backup. Gli scaglioni IRPEF e i plafond sono dati pubblici: restano.
- Commenti e costanti con riferimenti personali: nomi dei datori e loro colori
  (`stipendiService.js`), esempi con importi veri nei commenti (`dichiarazioni.js`,
  `fiscoUfficiale.js`), anno di adesione al fondo (`ANNO_ADESIONE`, `PRIMI_CINQUE`).
- Test in `tests/unit.mjs` che usano cifre vere.

## Passo 1 — nessuna perdita (versione A) — FATTO nella 3.65
- Store `fisco` (730, CU, interventi; `fiscoDati.js`), riempito da `seedFisco.js` con i
  soli record MANCANTI per id (mai sovrascritture, nessun flag). I calcoli leggono
  `state.fisco` tramite `dichiarazioni()`, `certificati()`, `interventiPluriennali()`.
- Lo store e' nel backup JSON (`STORE_DATI`) e nell'Excel (foglio "Fisco").
- Da fare dall'utente: aggiornare l'iPhone alla 3.65 e fare un BACKUP COMPLETO (JSON),
  da conservare (es. iCloud Drive). Un backup fatto PRIMA della 3.65 non contiene il
  fisco: dopo il passo 2 non basterebbe.

## Passo 2 — codice senza dati (versione B) — FATTO nella 3.66
- Eliminare i file di dati personali e le relative voci di `ASSETS`.
- Togliere le chiamate ai seed SENZA svuotare i seed: un seed vuoto con la logica a
  impronta cancellerebbe i record sul telefono. I dati già sul telefono non si toccano.
- Primo avvio a database vuoto: l'app propone "Ripristina da backup".
- Schermate Fisco/Stipendi con archivio fiscale vuoto: stato vuoto invece di errori
  (`saldoDichiarazioni` restituisce gia' null).
- Togliere `fiscoSeedData.js`, `seedFisco.js` e la chiamata in `app.js`.
- Test unitari ed e2e su un backup di prova con dati INVENTATI (fixture in `tests/`).
- Fatto: tolti `data/storico.js`, `seed*.js` e `*SeedData.js` (e dalla cache); datori e
  loro colori ricavati dalle buste (`datori()`), anno di adesione al fondo dai dati
  (`annoAdesione()`), commenti ed esempi senza nomi né importi veri. Benvenuto con
  "Ripristina da backup" a database vuoto; stati vuoti nelle schermate senza dati.
  Fixture: `tests/fixture/backupProva.mjs`.
- Resta il nome "Cometa" nei campi delle buste (`cometa_dipendente`, ...): fa parte del
  formato del backup, rinominarlo romperebbe i backup esistenti.

## Passo 3 — pulizia della storia (irreversibile)
- Togliere i file non basta: restano nella cronologia git e nei riferimenti delle PR.
- Soluzione: l'utente scarica il backup, poi cancella il repository da GitHub
  (Settings › Delete) e lo ricrea con LO STESSO NOME; si pubblica un solo commit pulito
  e si riattiva GitHub Pages. Stesso nome = stesso indirizzo = l'app e IndexedDB
  sull'iPhone restano dove sono.
- Ciò che è già stato scaricato da terzi in passato non è recuperabile.

# Assistente scacchi

Pagina per seguire una partita dal vivo: inserisci le mosse tue e dell'avversario e, quando tocca a te, vedi le tre mosse migliori.

- Tutto gira nel browser, anche offline dopo la prima apertura: nessun server, nessuna chiamata verso altri siti.
- Lo storico delle partite resta nel `localStorage` del dispositivo.
- Si installa sul telefono con "Aggiungi a schermata Home".

## Prova in locale

```bash
python3 -m http.server 8765
```

Poi apri http://localhost:8765. Test della logica: `node test.mjs`.

## Librerie incluse

- [chess.js](https://github.com/jhlywa/chess.js) 1.4.0, licenza BSD-2-Clause: `lib/LICENSE-chess.js.txt`.
- [Stockfish](https://github.com/official-stockfish/Stockfish) 19, versione WebAssembly lite single-thread di [stockfish.js](https://github.com/nmrugg/stockfish.js), licenza GPL v3: `lib/LICENSE-stockfish.txt`. Il codice sorgente è nei due repository linkati.

Se aggiorni un file, cambia `VERSIONE` in `sw.js`, altrimenti i dispositivi tengono la copia vecchia.

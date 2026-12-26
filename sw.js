// Tiene in memoria tutti i file: dopo la prima apertura la pagina funziona senza rete.
// Cambia il numero di versione a ogni modifica dei file, o i telefoni terranno la vecchia.
const VERSIONE = 'scacchi-v9';
const FILE = [
  './', 'index.html', 'style.css', 'app.js', 'logica.js', 'spiega.js', 'manifest.json', 'icon.svg', 'icon-180.png', 'icon-512.png',
  'lib/chess.js', 'lib/stockfish-19-lite-single.js', 'lib/stockfish-19-lite-single.wasm',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' scavalca la cache HTTP (GitHub Pages la tiene 10 minuti): senza, una versione nuova può salvare i file vecchi.
  e.waitUntil(caches.open(VERSIONE)
    .then((c) => c.addAll(FILE.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((k) => Promise.all(k.filter((n) => n !== VERSIONE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});

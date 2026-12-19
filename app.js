import { Chess } from './lib/chess.js';
import { leggiInfo, uciInSan, testoPunteggio, quota, ricostruisci, esito, italiano } from './logica.js';

const $ = (s) => document.querySelector(s);
const LETTERE = 'abcdefgh';
const PEZZI = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const CHIAVE = 'scacchi.partite';

// Stato
let partite = JSON.parse(localStorage.getItem(CHIAVE) || '[]');
let corrente = null;   // { id, inizio, colore, mosse[] }
let gioco = new Chess();
let scelta = null;     // casa del pezzo selezionato
let vista = null;      // { partita, i } quando si guarda lo storico
let linee = [];        // suggerimenti di Stockfish

// ---------- Salvataggio ----------
function salva() {
  partite = partite.filter((p) => p.id !== corrente.id);
  // Una partita senza mosse non finisce nello storico.
  if (corrente.mosse.length) partite.unshift({ ...corrente, esito: esito(gioco) });
  localStorage.setItem(CHIAVE, JSON.stringify(partite));
  localStorage.setItem('scacchi.corrente', JSON.stringify(corrente));
}

function nuovaPartita(colore) {
  corrente = { id: Date.now(), inizio: new Date().toISOString(), colore, mosse: [] };
  gioco = new Chess();
  scelta = null;
  vista = null;
  salva();
  aggiorna();
}

// ---------- Motore ----------
const motore = new Worker('lib/stockfish-19-lite-single.js');
let cercando = false;
let rilancia = false;

motore.onmessage = (e) => {
  const riga = String(e.data);
  if (riga.startsWith('bestmove')) {
    cercando = false;
    if (rilancia) { rilancia = false; avvia(); }
    return;
  }
  const l = rilancia ? null : leggiInfo(riga);
  if (l) { linee[l.n - 1] = l; disegnaConsigli(); }
};
motore.postMessage('uci');
motore.postMessage('setoption name MultiPV value 3');

function tocca_a_me() { return !vista && !gioco.isGameOver() && gioco.turn() === corrente.colore; }

function analizza() {
  linee = [];
  if (cercando) { rilancia = true; motore.postMessage('stop'); }
  else avvia();
}

function avvia() {
  if (!tocca_a_me()) return;
  linee = [];
  cercando = true;
  motore.postMessage('position fen ' + gioco.fen());
  motore.postMessage('go movetime ' + $('#tempo').value);
}

// ---------- Mosse ----------
function gioca(m) {
  gioco.move(m);
  corrente.mosse = gioco.history();
  scelta = null;
  salva();
  aggiorna();
}

function clic(casa) {
  if (vista || gioco.isGameOver()) return;
  if (scelta) {
    const possibili = gioco.moves({ square: scelta, verbose: true }).filter((m) => m.to === casa);
    if (possibili.length) {
      if (possibili.some((m) => m.promotion)) return chiediPromozione(scelta, casa);
      return gioca({ from: scelta, to: casa });
    }
  }
  // Si inseriscono le mosse di entrambi: si seleziona il colore che deve muovere.
  const p = gioco.get(casa);
  scelta = p && p.color === gioco.turn() && casa !== scelta ? casa : null;
  disegnaScacchiera();
}

function chiediPromozione(da, a) {
  const box = $('#promo-scelte');
  const colore = gioco.turn();
  box.replaceChildren(...['q', 'r', 'b', 'n'].map((t) => {
    const b = document.createElement('button');
    b.innerHTML = `<span class="pezzo ${colore}">${PEZZI[t]}&#xFE0E;</span>`;
    b.onclick = () => { $('#dlg-promo').close(); gioca({ from: da, to: a, promotion: t }); };
    return b;
  }));
  $('#dlg-promo').showModal();
}

// ---------- Disegno ----------
function posizione() { return vista ? ricostruisci(vista.partita.mosse, vista.i) : gioco; }
function colore() { return vista ? vista.partita.colore : corrente.colore; }

// Casa -> colonna/riga sullo schermo, con la scacchiera girata per il Nero.
function xy(casa) {
  const f = LETTERE.indexOf(casa[0]);
  const r = Number(casa[1]) - 1;
  return colore() === 'w' ? [f, 7 - r] : [7 - f, r];
}

function disegnaScacchiera() {
  const pos = posizione();
  const ultima = pos.history({ verbose: true }).at(-1);
  const mete = scelta ? pos.moves({ square: scelta, verbose: true }).map((m) => m.to) : [];
  const caselle = [];
  for (let riga = 0; riga < 8; riga++) {
    for (let col = 0; col < 8; col++) {
      const f = colore() === 'w' ? col : 7 - col;
      const r = colore() === 'w' ? 7 - riga : riga;
      const casa = LETTERE[f] + (r + 1);
      const b = document.createElement('button');
      b.className = 'casa ' + ((f + r) % 2 ? 'chiara' : 'scura');
      b.setAttribute('aria-label', casa);
      if (ultima && (ultima.from === casa || ultima.to === casa)) b.classList.add('ultima');
      if (casa === scelta) b.classList.add('scelta');
      if (mete.includes(casa)) b.classList.add('meta');
      const p = pos.get(casa);
      if (p) {
        if (p.type === 'k' && p.color === pos.turn() && pos.inCheck()) b.classList.add('scacco');
        b.insertAdjacentHTML('beforeend', `<span class="pezzo ${p.color}">${PEZZI[p.type]}&#xFE0E;</span>`);
      }
      if (riga === 7) b.insertAdjacentHTML('beforeend', `<span class="coord f">${LETTERE[f]}</span>`);
      if (col === 0) b.insertAdjacentHTML('beforeend', `<span class="coord r">${r + 1}</span>`);
      b.onclick = () => clic(casa);
      caselle.push(b);
    }
  }
  $('#scacchiera').replaceChildren(...caselle);
}

function disegnaFrecce() {
  const svg = $('#frecce');
  const colori = ['#4f9d69', '#4f9d6999', '#4f9d6966'];
  svg.innerHTML = linee.slice(0, 3).map((l, i) => {
    if (!l) return '';
    const [x1, y1] = xy(l.pv[0].slice(0, 2));
    const [x2, y2] = xy(l.pv[0].slice(2, 4));
    return `<line x1="${x1 + .5}" y1="${y1 + .5}" x2="${x2 + .5}" y2="${y2 + .5}" stroke="${colori[i]}" stroke-width="${.18 - i * .04}" stroke-linecap="round" marker-end="url(#punta${i})"/>`;
  }).join('') + colori.map((c, i) =>
    `<marker id="punta${i}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="2.4" markerHeight="2.4" orient="auto"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker>`).join('');
}

function disegnaConsigli() {
  const ol = $('#consigli');
  if (!tocca_a_me()) { ol.replaceChildren(); disegnaFrecce(); return; }
  ol.innerHTML = linee.filter(Boolean).map((l) => {
    const [prima, ...seguito] = uciInSan(gioco.fen(), l.pv).map(italiano);
    return `<li><span class="mossa">${prima ?? '?'}</span><span class="punti">${testoPunteggio(l)}</span><span class="seguito">${seguito.join(' ')}</span></li>`;
  }).join('') || '<li>Sto pensando…</li>';
  if (linee[0]) $('#barra-pieno').style.height = quota(linee[0]) * 100 + '%';
  disegnaFrecce();
}

function disegnaStato() {
  const pos = posizione();
  let t;
  if (pos.isGameOver()) t = 'Partita finita: ' + esito(pos) + (pos.isCheckmate() ? ' (scacco matto)' : '');
  else if (vista) t = `Mossa ${vista.i} di ${vista.partita.mosse.length}`;
  else if (tocca_a_me()) t = 'Tocca a te. Le mosse migliori, con il vantaggio per te in pedoni:';
  else t = "Tocca all'avversario: inserisci la sua mossa sulla scacchiera.";
  if (!vista && pos.inCheck() && !pos.isGameOver()) t = 'Scacco! ' + t;
  $('#stato').textContent = t;
}

function disegnaMosse() {
  const mosse = vista ? vista.partita.mosse : corrente.mosse;
  const attuale = vista ? vista.i : mosse.length;
  const righe = [];
  for (let i = 0; i < mosse.length; i += 2) {
    const s = (j) => mosse[j] ? `<span data-i="${j + 1}" class="${j + 1 === attuale ? 'attuale' : ''}">${italiano(mosse[j])}</span>` : '';
    righe.push(`<li>${s(i)} ${s(i + 1)}</li>`);
  }
  $('#mosse').innerHTML = righe.join('') || '<li class="vuota">Nessuna mossa</li>';
}

function aggiorna() {
  $('#vista-bar').hidden = !vista;
  if (vista) {
    const d = new Date(vista.partita.inizio).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
    $('#vista-titolo').textContent = `Partita del ${d}`;
  }
  $('#barra').style.visibility = vista ? 'hidden' : 'visible';
  $('#btn-annulla').disabled = !!vista;
  disegnaScacchiera();
  disegnaStato();
  disegnaMosse();
  analizza();
  disegnaConsigli();
}

// ---------- Storico ----------
function apriStorico() {
  const ul = $('#lista-partite');
  ul.innerHTML = partite.map((p) => {
    const d = new Date(p.inizio).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' });
    return `<li><button class="apri" data-id="${p.id}">${d}<small>Giocavi col ${p.colore === 'w' ? 'Bianco' : 'Nero'} · ${p.mosse.length} mosse · ${p.esito}</small></button><button class="elimina" data-id="${p.id}" aria-label="Elimina">Elimina</button></li>`;
  }).join('') || '<li>Ancora nessuna partita.</li>';
  $('#dlg-storico').showModal();
}

$('#lista-partite').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const p = partite.find((x) => x.id === Number(b.dataset.id));
  if (b.classList.contains('elimina')) {
    if (!confirm('Eliminare questa partita dallo storico?')) return;
    partite = partite.filter((x) => x !== p);
    localStorage.setItem(CHIAVE, JSON.stringify(partite));
    return apriStorico();
  }
  $('#dlg-storico').close();
  vista = { partita: p, i: p.mosse.length };
  scelta = null;
  aggiorna();
};

$('#mosse').onclick = (e) => {
  const i = Number(e.target.dataset?.i);
  if (!i) return;
  // Toccando una mossa della partita in corso si apre la sua cronologia.
  if (!vista) vista = { partita: corrente, i };
  else vista.i = i;
  aggiorna();
};

function sposta(d) {
  vista.i = Math.max(0, Math.min(vista.partita.mosse.length, vista.i + d));
  aggiorna();
}

// ---------- Comandi ----------
$('#btn-nuova').onclick = () => $('#dlg-nuova').showModal();
$('#dlg-nuova').onclick = (e) => {
  const v = e.target.value;
  if (v !== 'w' && v !== 'b') return;
  $('#dlg-nuova').close();
  nuovaPartita(v);
};
$('#btn-storico').onclick = apriStorico;
$('#storico-chiudi').onclick = () => $('#dlg-storico').close();
$('#btn-annulla').onclick = () => {
  if (!gioco.undo()) return;
  corrente.mosse = gioco.history();
  scelta = null;
  salva();
  aggiorna();
};
$('#vista-prima').onclick = () => sposta(-1);
$('#vista-dopo').onclick = () => sposta(1);
$('#vista-esci').onclick = () => { vista = null; aggiorna(); };
$('#tempo').value = localStorage.getItem('scacchi.tempo') || '3000';
$('#tempo').onchange = () => { localStorage.setItem('scacchi.tempo', $('#tempo').value); analizza(); };

// ---------- Avvio ----------
const salvata = JSON.parse(localStorage.getItem('scacchi.corrente') || 'null');
if (salvata) {
  corrente = salvata;
  gioco = ricostruisci(salvata.mosse);
  aggiorna();
} else {
  corrente = { id: Date.now(), inizio: new Date().toISOString(), colore: 'w', mosse: [] };
  aggiorna();
  $('#dlg-nuova').showModal();
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

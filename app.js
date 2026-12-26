import { Chess } from './lib/chess.js';
import { leggiInfo, uciInSan, testoPunteggio, quota, ricostruisci, risultato, italiano, MULTIPV, scegliMossa, livelloAuto, tipoEsito, riepilogo } from './logica.js';
import { giudica, spiega, domanda, GIUDIZI } from './spiega.js';

const $ = (s) => document.querySelector(s);
const LETTERE = 'abcdefgh';
const PEZZI = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const CHIAVE = 'scacchi.partite';

// Stato
let partite = JSON.parse(localStorage.getItem(CHIAVE) || '[]');
let corrente = null;   // { id, inizio, colore, mosse[], fine? } fine: 'vinta' | 'persa' | 'patta' dichiarato a mano
let gioco = new Chess();
let scelta = null;     // casa del pezzo selezionato
let vista = null;      // { partita, i, alt? } quando si guarda lo storico; alt: mossa alternativa (UCI) mostrata con la freccia
let linee = [];        // suggerimenti di Stockfish, in ordine
let scelto = 0;        // consiglio evidenziato sulla scacchiera (livello 100)
let consiglio = null;  // livelli 50 e 0: indice della mossa scelta, fissato a fine calcolo
let preferito = localStorage.getItem('scacchi.livello') || '100';   // '100' | '50' | '0' | 'auto'

// ---------- Livello ----------
// Livello in uso nella partita; le partite di prima dei livelli erano a 100.
function livello() { return corrente.livello ?? 100; }
function effettivo(pref) { return pref === 'auto' ? livelloAuto(partite, corrente?.id) : Number(pref); }

function cambiaLivello(pref) {
  preferito = pref;
  localStorage.setItem('scacchi.livello', pref);
  corrente.livello = effettivo(pref);
  corrente.auto = pref === 'auto';
  salva();
  aggiorna();
}

// ---------- Salvataggio ----------
function salva() {
  partite = partite.filter((p) => p.id !== corrente.id);
  // Una partita senza mosse non finisce nello storico.
  if (corrente.mosse.length) partite.unshift({ ...corrente, esito: risultato(gioco, corrente.colore, corrente.fine) });
  localStorage.setItem(CHIAVE, JSON.stringify(partite));
  localStorage.setItem('scacchi.corrente', JSON.stringify(corrente));
}

function nuovaPartita(colore) {
  corrente = { id: Date.now(), inizio: new Date().toISOString(), colore, mosse: [] };
  corrente.livello = effettivo(preferito);
  corrente.auto = preferito === 'auto';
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
    if (rilancia) { rilancia = false; avvia(); return; }
    // Livelli 50 e 0: la mossa si sceglie una volta sola, a calcolo finito, così non salta mentre Stockfish pensa.
    if (livello() !== 100 && tocca_a_me() && linee.length) { consiglio = scegliMossa(linee, livello()); disegnaConsigli(); }
    return;
  }
  const l = rilancia ? null : leggiInfo(riga);
  if (l) { linee[l.n - 1] = l; disegnaConsigli(); }
};
motore.postMessage('uci');

function finita() { return gioco.isGameOver() || !!corrente.fine; }

// Partita a cui si può dare un esito: quella in corso, o una dello storico guardata sull'ultima mossa.
function daChiudere() {
  if (!vista) return finita() ? null : corrente;
  const p = vista.partita;
  if (vista.i !== p.mosse.length || p.fine || ricostruisci(p.mosse).isGameOver()) return null;
  return p;
}
function tocca_a_me() { return !vista && !finita() && gioco.turn() === corrente.colore; }

function analizza() {
  linee = [];
  scelto = 0;
  consiglio = null;
  if (cercando) { rilancia = true; motore.postMessage('stop'); }
  else avvia();
}

function avvia() {
  if (!tocca_a_me()) return;
  linee = [];
  consiglio = null;
  cercando = true;
  motore.postMessage('setoption name MultiPV value ' + MULTIPV[livello()]);
  motore.postMessage('position fen ' + gioco.fen());
  motore.postMessage('go movetime ' + $('#tempo').value);
}

// ---------- Mosse ----------
function gioca(m) {
  const consigliata = livello() !== 100 && consiglioMostrato()?.pv[0];
  const fatta = gioco.move(m);
  // Ai livelli 50 e 0 il consiglio può essere debole apposta: l'analisi non deve contarlo come errore di chi gioca.
  if (consigliata === fatta.lan) (corrente.consigliate ??= []).push(gioco.history().length - 1);
  corrente.mosse = gioco.history();
  scelta = null;
  salva();
  aggiorna();
}

function clic(casa) {
  if (vista || finita()) return;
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
function posizione() { return vista ? ricostruisci(vista.partita.mosse, vista.alt ? vista.i - 1 : vista.i) : gioco; }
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
  disegnaFrecce(); // le case nuove perdono l'evidenziazione del consiglio
}

// Evidenzia sulla scacchiera solo il consiglio scelto: freccia e case di partenza e arrivo.
function disegnaFrecce() {
  document.querySelectorAll('.casa.consiglio').forEach((c) => c.classList.remove('consiglio'));
  const l = consiglioMostrato();
  if (!l) { $('#frecce').innerHTML = ''; return; }
  const da = l.pv[0].slice(0, 2), a = l.pv[0].slice(2, 4);
  for (const c of [da, a]) document.querySelector(`.casa[aria-label="${c}"]`)?.classList.add('consiglio');
  const [x1, y1] = xy(da), [x2, y2] = xy(a);
  // La linea si ferma prima del centro della casa d'arrivo, così la punta non copre il pezzo.
  const lung = Math.hypot(x2 - x1, y2 - y1), k = (lung - .32) / lung;
  $('#frecce').innerHTML = `<marker id="punta" viewBox="0 0 10 10" refX="2" refY="5" markerWidth="2.6" markerHeight="2.6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#e2b04a"/></marker>`
    + `<line x1="${x1 + .5}" y1="${y1 + .5}" x2="${x1 + .5 + (x2 - x1) * k}" y2="${y1 + .5 + (y2 - y1) * k}" stroke="#e2b04a" stroke-opacity=".9" stroke-width=".16" stroke-linecap="round" marker-end="url(#punta)"/>`;
}

// La riga evidenziata sulla scacchiera: a 100 quella toccata, a 50 e 0 l'unica scelta (solo a calcolo finito).
function consiglioMostrato() {
  if (vista?.alt) return { pv: [vista.alt] };
  if (!tocca_a_me()) return null;
  if (livello() === 100) return linee[scelto];
  return consiglio === null ? null : linee[consiglio];
}

function voce(l, i, sel, rango) {
  const [prima, ...seguito] = uciInSan(gioco.fen(), l.pv).map(italiano);
  return `<li${i === null ? '' : ` data-n="${i}"`} class="${sel ? 'sel' : ''}" aria-selected="${sel}"><span class="rango">${rango}</span>`
    + `<span class="mossa">${prima ?? '?'}</span><span class="punti">${testoPunteggio(l)}</span>`
    + `<span class="seguito">${seguito.length ? 'poi ' + seguito.join(' ') : ''}</span></li>`;
}

function disegnaConsigli() {
  const ol = $('#consigli');
  if (!tocca_a_me()) { ol.replaceChildren(); disegnaFrecce(); return; }
  if (livello() === 100) {
    ol.innerHTML = linee.map((l, i) => (l ? voce(l, i, i === scelto, i + 1) : '')).join('')
      || '<li class="attesa">Sto pensando…</li>';
  } else {
    // Un consiglio solo: con la classifica in vista la migliore sarebbe sempre lì.
    const l = consiglioMostrato();
    ol.innerHTML = l ? voce(l, null, true, '✓') : '<li class="attesa">Sto pensando…</li>';
  }
  if (linee[0]) $('#barra-pieno').style.height = quota(linee[0]) * 100 + '%';
  disegnaFrecce();
}

// pointerdown e non click: la lista si ridisegna mentre Stockfish pensa e un click a metà andrebbe perso.
$('#consigli').addEventListener('pointerdown', (e) => {
  const li = e.target.closest('li[data-n]');
  if (!li) return;
  scelto = Number(li.dataset.n);
  disegnaConsigli();
});

function disegnaStato() {
  const pos = posizione();
  const p = vista ? vista.partita : corrente;
  // L'esito dichiarato a mano vale solo sull'ultima mossa della partita.
  const fine = !vista || vista.i === p.mosse.length ? p.fine : null;
  let t;
  if (vista?.alt) t = `Al posto di ${italiano(p.mosse[vista.i - 1])}: la freccia mostra l'alternativa`;
  else if (pos.isGameOver() || fine) t = 'Partita finita: ' + risultato(pos, p.colore, fine).toLowerCase();
  else if (vista) t = `Mossa ${vista.i} di ${vista.partita.mosse.length}`;
  else if (tocca_a_me()) t = livello() === 100 ? 'Tocca a te: scegli un consiglio' : 'Tocca a te';
  else t = "Tocca all'avversario: inserisci la sua mossa";
  if (!vista && pos.inCheck() && !finita()) t = 'Scacco. ' + t;
  $('#stato').textContent = t;
}

function disegnaMosse() {
  const mosse = vista ? vista.partita.mosse : corrente.mosse;
  const attuale = vista ? vista.i : mosse.length;
  const giudizi = vista && giudiziDi(vista.partita);
  const segno = (j) => {
    const g = giudizi && giudizi[j];
    return g && GIUDIZI[g.tipo].segno ? `<b class="${g.tipo}" title="${GIUDIZI[g.tipo].nome}">${GIUDIZI[g.tipo].segno}</b>` : '';
  };
  const righe = [];
  for (let i = 0; i < mosse.length; i += 2) {
    const s = (j) => mosse[j] ? `<span data-i="${j + 1}" class="${j + 1 === attuale ? 'attuale' : ''}">${italiano(mosse[j])}${segno(j)}</span>` : '';
    righe.push(`<li>${s(i)} ${s(i + 1)}</li>`);
  }
  $('#mosse').innerHTML = righe.join('') || '<li class="vuota">Nessuna mossa</li>';
  $('#mosse .attuale')?.scrollIntoView({ block: 'nearest' });
}

function aggiorna() {
  $('#vista-bar').hidden = !vista;
  document.querySelector('main').classList.toggle('rivedi', !!vista);
  if (analisi && analisi.partita.id !== vista?.partita.id) fermaAnalisi();
  if (vista) {
    const d = new Date(vista.partita.inizio).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
    $('#vista-titolo').textContent = `Partita del ${d}`;
  }
  $('#barra').style.visibility = vista ? 'hidden' : 'visible';
  $('#btn-annulla').disabled = !!vista;
  $('#btn-fine').disabled = !daChiudere();
  disegnaLivello();
  disegnaScacchiera();
  disegnaStato();
  disegnaMosse();
  analizza();
  disegnaConsigli();
  disegnaAnalisi();
}

// Pulsanti del livello: segnano quello della partita in corso; in Auto dicono a quanto gioca questa partita.
function disegnaLivello() {
  $('#livello-bar').hidden = !!vista;
  const attivo = corrente.auto ? 'auto' : String(livello());
  document.querySelectorAll('#livello-bar button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.livello === attivo));
  $('#livello-nota').textContent = corrente.auto ? `questa partita: ${livello()}` : '';
}

// ---------- Storico ----------
const NOMI = { vinta: 'vinte', persa: 'perse', patta: 'patte' };
function conteggio(c) {
  const tot = c.vinta + c.persa + c.patta;
  return Object.keys(NOMI).filter((k) => c[k]).map((k) => `${c[k]} ${c[k] === 1 ? k : NOMI[k]}`).join(' · ')
    + (tot ? ` · ${Math.round((c.vinta / tot) * 100)}% vinte` : '');
}

function disegnaRiepilogo() {
  const r = riepilogo(partite);
  const t = r.totale, tot = t.vinta + t.persa + t.patta;
  if (!tot) return '';
  // Le larghezze si danno dopo, da JS: la CSP della pagina blocca gli attributi style nell'HTML.
  const barra = Object.keys(NOMI).map((k) => (t[k] ? `<span class="${k}" data-peso="${t[k]}"></span>` : '')).join('');
  const righe = [100, 50, 0].filter((lv) => conteggio(r.livelli[lv]))
    .map((lv) => `<li><b>Livello ${lv}</b> ${conteggio(r.livelli[lv])}</li>`).join('');
  return `<div class="ripartizione" aria-hidden="true">${barra}</div><p>${conteggio(t)}</p><ul class="per-livello">${righe}</ul>${disegnaAndamento()}`;
}

// Percentuale di vittorie nel tempo: con poche partite non dice niente, quindi compare da 20 partite concluse.
function disegnaAndamento() {
  const concluse = partite.filter((p) => tipoEsito(p.esito)).reverse();   // dalla più vecchia
  if (concluse.length < 20) return '';
  let vinte = 0;
  const punti = concluse.map((p, k) => {
    if (tipoEsito(p.esito) === 'vinta') vinte++;
    return `${(k / (concluse.length - 1)) * 100},${100 - (vinte / (k + 1)) * 100}`;
  }).join(' ');
  return `<figure class="andamento"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Percentuale di vittorie nel tempo">`
    + `<line x1="0" y1="50" x2="100" y2="50"/><polyline points="${punti}"/></svg><figcaption>% di vittorie nel tempo · la riga in mezzo è il 50%</figcaption></figure>`;
}

function apriStorico() {
  $('#riepilogo-storico').innerHTML = disegnaRiepilogo();
  document.querySelectorAll('.ripartizione span').forEach((s) => { s.style.flexGrow = s.dataset.peso; });
  const ul = $('#lista-partite');
  ul.innerHTML = partite.map((p) => {
    const d = new Date(p.inizio).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' });
    const lv = `livello ${p.auto ? 'Auto→' : ''}${p.livello ?? 100}`;
    return `<li class="${tipoEsito(p.esito) ?? ''}"><button class="apri" data-id="${p.id}">${d}<small>Giocavi col ${p.colore === 'w' ? 'Bianco' : 'Nero'} · ${p.mosse.length} mosse · ${lv} · <span class="esito">${p.esito}</span></small></button><button class="elimina" data-id="${p.id}" aria-label="Elimina">Elimina</button></li>`;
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
    delete analisiSalvate[p.id];
    salvaAnalisi();
    localStorage.setItem(CHIAVE, JSON.stringify(partite));
    return apriStorico();
  }
  $('#dlg-storico').close();
  vista = { partita: p, i: completa(p) ? 0 : p.mosse.length };
  scelta = null;
  aggiorna();
};

$('#mosse').onclick = (e) => {
  const i = Number(e.target.closest('[data-i]')?.dataset.i);
  if (!i) return;
  // Toccando una mossa della partita in corso si apre la sua cronologia.
  if (!vista) vista = { partita: corrente, i };
  else { vista.i = i; vista.alt = null; }
  aggiorna();
};

function sposta(d) {
  vista.alt = null;
  vista.i = Math.max(0, Math.min(vista.partita.mosse.length, vista.i + d));
  aggiorna();
}

// ---------- Analisi della partita ----------
// Sta in una chiave a parte: si può sempre rifare, quindi non deve mai mettere a rischio il salvataggio delle partite.
const CHIAVE_ANALISI = 'scacchi.analisi';
let analisiSalvate = {};   // id partita -> { mosse, posizioni }: posizioni[k] = righe di Stockfish prima della mossa k
try { analisiSalvate = JSON.parse(localStorage.getItem(CHIAVE_ANALISI)) ?? {}; } catch { /* rovinata: si rifà */ }
let analisi = null;        // quella in corso: { partita, motore }
let erroreAnalisi = false;

function salvaAnalisi() {
  // shortcut: si tengono le ultime 100 analisi (circa 2 MB su 5 di localStorage), IndexedDB se non bastano.
  for (const id of Object.keys(analisiSalvate).sort((a, b) => a - b).slice(0, -100)) delete analisiSalvate[id];
  try { localStorage.setItem(CHIAVE_ANALISI, JSON.stringify(analisiSalvate)); } catch { /* spazio finito: resta fino alla chiusura */ }
}

// Analisi di una partita, anche a metà; null se manca o se le mosse sono cambiate dopo.
function analisiDi(p) {
  const a = analisiSalvate[p.id];
  return a && a.mosse === p.mosse.join(' ') ? a : null;
}
function completa(p) { return analisiDi(p)?.posizioni.length === p.mosse.length + 1; }
function giudiziDi(p) { return completa(p) ? giudica(p.mosse, analisiDi(p).posizioni) : null; }

function fermaAnalisi() {
  analisi?.motore.terminate();
  analisi = null;
  salvaAnalisi();   // le posizioni già fatte restano: si riprende da lì
}

// Un motore a parte, chiuso a fine lavoro: quello dei consigli non se ne accorge.
function avviaAnalisi(p) {
  if (analisi) return;
  erroreAnalisi = false;
  const a = analisiDi(p) ?? (analisiSalvate[p.id] = { mosse: p.mosse.join(' '), posizioni: [] });
  const m = new Worker('lib/stockfish-19-lite-single.js');
  analisi = { partita: p, motore: m };
  let righe = [], complete = [];
  const prossima = () => {
    const k = a.posizioni.length;
    if (k > p.mosse.length) { fermaAnalisi(); vista.i = 0; return aggiorna(); }   // si parte dal riepilogo
    const c = ricostruisci(p.mosse, k);
    if (c.isGameOver()) { a.posizioni.push([]); return prossima(); }
    righe = [];
    complete = [];
    m.postMessage('position fen ' + c.fen());
    m.postMessage('go movetime 1000');
  };
  m.onmessage = (e) => {
    const riga = String(e.data);
    if (riga.startsWith('bestmove')) {
      a.posizioni.push(complete);
      disegnaAnalisi();
      return prossima();
    }
    const l = / (upper|lower)bound /.test(riga) ? null : leggiInfo(riga);
    if (!l) return;
    righe[l.n - 1] = { ...l, pv: l.pv.slice(0, 8) };
    // Si tiene solo un giro finito: a metà di uno nuovo la stessa mossa può comparire in due righe.
    if (righe.every((r) => r.depth === l.depth)) complete = [...righe];
  };
  m.onerror = () => { erroreAnalisi = true; fermaAnalisi(); disegnaAnalisi(); };
  m.postMessage('uci');
  m.postMessage('setoption name MultiPV value 3');
  disegnaAnalisi();
  prossima();
}

const nomeMossa = (p, k) => `${Math.floor(k / 2) + 1}${k % 2 ? '…' : '.'} ${italiano(p.mosse[k])}`;
const debole = (p, k) => !!p.consigliate?.includes(k);

function riepilogoAnalisi(p, giudizi) {
  const conta = (chi) => ['imprecisione', 'errore', 'grave'].map((t) => giudizi.filter((g, k) => g.tipo === t && chi(g, k)).length);
  const testo = ([i, e, g]) => `errori gravi ${g} · errori ${e} · imprecisioni ${i}`;
  const mie = (g) => g.chi === p.colore;
  const apposta = giudizi.filter((g, k) => mie(g) && debole(p, k) && g.calo >= 5).length;
  const momenti = giudizi.map((g, k) => ({ ...g, k })).filter((g) => g.calo >= 10).sort((a, b) => b.calo - a.calo).slice(0, 3).sort((a, b) => a.k - b.k);
  return `<p><b>Tu</b> ${testo(conta((g, k) => mie(g) && !debole(p, k)))}</p><p><b>Avversario</b> ${testo(conta((g) => !mie(g)))}</p>`
    + (apposta ? `<p class="nota">Non contate: ${apposta} mosse deboli consigliate apposta dall'app per il livello scelto.</p>` : '')
    + (momenti.length ? `<p>Momenti decisivi:</p><div class="momenti">${momenti.map((g) => `<button data-vai="${g.k + 1}">${nomeMossa(p, g.k)} <b class="${g.tipo}">${GIUDIZI[g.tipo].segno}</b></button>`).join('')}</div>` : '<p>Nessun errore decisivo.</p>')
    + '<p class="nota">Tocca una mossa per la spiegazione.</p>';
}

function schedaMossa(p, giudizi) {
  const k = vista.i - 1;
  const s = spiega(p.mosse, analisiDi(p).posizioni, k, giudizi);
  const frasi = (v) => v.map((t) => `<p>${t}</p>`).join('');
  return `<h2><b class="${s.tipo}">${s.nome}${s.segno ? ' ' + s.segno : ''}</b> ${nomeMossa(p, k)} · ${s.chi === p.colore ? 'tu' : 'avversario'}</h2>`
    + `<p class="nota">Probabilità di vincere di chi muove: ${Math.round(s.prima)}% → ${Math.round(s.dopo)}%</p>`
    + (debole(p, k) && s.calo >= 5 ? `<p class="nota">Non è un errore tuo: te l'aveva consigliata l'app, debole apposta per il livello.</p>` : '')
    + `<h3>Cosa fa</h3>${frasi(s.perche)}`
    + (s.problemi.length ? `<h3>Perché è sbagliata</h3>${frasi(s.problemi)}` : '')
    + (s.punizione ? `<h3>Risposta migliore: ${s.punizione.mossa}</h3>${frasi(s.punizione.motivi)}<p class="nota">Seguito: ${s.punizione.seguito}</p>` : '')
    + (s.alternative.length ? `<h3>${s.tipo === 'migliore' ? 'Altre possibilità' : 'Meglio o in alternativa'}</h3>`
      + s.alternative.map((a) => `<button class="alternativa" data-alt="${a.uci}" aria-pressed="${vista.alt === a.uci}"><b>${a.mossa}</b> <span>${a.punti}</span>`
        + `<small>${a.motivi.join(' ') || 'Mossa di posizione.'}</small><small class="nota">Seguito: ${a.seguito}</small></button>`).join('') : '')
    + '<button data-copia>Copia per Claude</button>';
}

function disegnaAnalisi() {
  const box = $('#analisi');
  box.hidden = !vista;
  if (!vista) return;
  const p = vista.partita, giudizi = giudiziDi(p);
  if (!p.mosse.length) { box.innerHTML = ''; return; }
  if (giudizi) box.innerHTML = vista.i ? schedaMossa(p, giudizi) : riepilogoAnalisi(p, giudizi);
  else if (analisi) box.innerHTML = `<p>Analizzo la mossa ${Math.min(analisiDi(p).posizioni.length + 1, p.mosse.length)} di ${p.mosse.length}…</p><progress max="${p.mosse.length + 1}" value="${analisiDi(p).posizioni.length}" aria-label="Avanzamento dell'analisi"></progress><p class="nota">Tieni aperta la partita: se esci, riprende da qui.</p>`;
  else {
    box.innerHTML = `${erroreAnalisi ? '<p>L\'analisi si è interrotta. Riprova.</p>' : ''}<button data-analizza>${analisiDi(p)?.posizioni.length ? "Riprendi l'analisi" : 'Analizza partita'}</button>`
      + `<p class="nota">Spiega ogni mossa. Ci vuole circa ${Math.ceil((p.mosse.length + 1) / 60)} min, poi resta salvata.</p>`;
  }
}

$('#analisi').onclick = async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const p = vista.partita;
  if ('analizza' in b.dataset) return avviaAnalisi(p);
  if (b.dataset.vai) { vista.i = Number(b.dataset.vai); vista.alt = null; $('#analisi').scrollTop = 0; return aggiorna(); }
  if (b.dataset.alt) {
    const su = $('#analisi').scrollTop;
    vista.alt = vista.alt === b.dataset.alt ? null : b.dataset.alt;
    aggiorna();
    $('#analisi').scrollTop = su;
    return;
  }
  try {
    await navigator.clipboard.writeText(domanda(p.mosse, analisiDi(p).posizioni, vista.i - 1, p.colore));
    b.textContent = 'Copiato: incollalo in Claude';
  } catch { b.textContent = 'Copia non riuscita, riprova'; }
};

// ---------- Comandi ----------
$('#btn-nuova').onclick = () => $('#dlg-nuova').showModal();
$('#btn-nuova').addEventListener('click', disegnaSceltaLivello);
function disegnaSceltaLivello() {
  document.querySelectorAll('#nuova-livello button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.livello === preferito));
}
$('#livello-bar').onclick = (e) => {
  const b = e.target.closest('button[data-livello]');
  if (b) cambiaLivello(b.dataset.livello);
};
$('#dlg-nuova').onclick = (e) => {
  const lv = e.target.closest('button[data-livello]');
  if (lv) {
    preferito = lv.dataset.livello;
    localStorage.setItem('scacchi.livello', preferito);
    return disegnaSceltaLivello();
  }
  const v = e.target.value;
  if (v !== 'w' && v !== 'b') return;
  $('#dlg-nuova').close();
  nuovaPartita(v);
};
$('#btn-storico').onclick = apriStorico;
$('#storico-chiudi').onclick = () => $('#dlg-storico').close();
$('#btn-annulla').onclick = () => {
  // Dopo un esito dichiarato per sbaglio, il primo Annulla riapre la partita.
  if (corrente.fine) { delete corrente.fine; salva(); aggiorna(); return; }
  if (!gioco.undo()) return;
  corrente.mosse = gioco.history();
  corrente.consigliate = corrente.consigliate?.filter((k) => k < corrente.mosse.length);
  scelta = null;
  salva();
  aggiorna();
};
$('#btn-fine').onclick = () => $('#dlg-fine').showModal();
$('#dlg-fine').onclick = (e) => {
  const v = e.target.closest('button')?.value;
  if (v === undefined) return;
  $('#dlg-fine').close();
  const p = daChiudere();
  if (!p || !['vinta', 'persa', 'patta'].includes(v)) return;
  p.fine = v;
  if (p.id === corrente.id) { corrente.fine = v; salva(); }
  else {
    // Partita vecchia dello storico: si aggiorna solo la sua voce.
    p.esito = risultato(ricostruisci(p.mosse), p.colore, v);
    localStorage.setItem(CHIAVE, JSON.stringify(partite));
  }
  scelta = null;
  aggiorna();
};
$('#vista-riepilogo').onclick = () => sposta(-vista.i);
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
  disegnaSceltaLivello();
  $('#dlg-nuova').showModal();
}

if ('serviceWorker' in navigator) {
  // Versione nuova pronta: la pagina si ricarica da sola (la partita è salvata a ogni mossa). Alla prima visita non serve.
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => location.reload());
  navigator.serviceWorker.register('sw.js').then((r) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); });
  });
}

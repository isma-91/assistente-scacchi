// Il «perché» di ogni mossa, ricavato dalla scacchiera e dalle righe di Stockfish. Funzioni pure: `node test.mjs`.
// Una frase esce solo se la condizione è verificata sulla posizione: senza un motivo certo lo si dice.
import { Chess } from './lib/chess.js';
import { uciInSan, italiano, testoPunteggio } from './logica.js';

const VALORE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NOME = { p: 'il pedone', n: 'il cavallo', b: "l'alfiere", r: 'la torre', q: 'la donna', k: 'il re' };
const altro = (c) => (c === 'w' ? 'b' : 'w');
const inCasa = (p) => `${NOME[p.type]} in ${p.square}`;
const elenca = (v) => (v.length < 2 ? v.join('') : v.slice(0, -1).join(', ') + ' e ' + v.at(-1));
const pezzi = (c, col) => c.board().flat().filter((p) => p && p.color === col);
const muovi = (c, uci) => c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

// ---------- Giudizio ----------
// Probabilità di vincere (0-100) per chi muove. Un pedone perso conta molto in parità e quasi niente a partita già vinta.
// Formula e soglie sono quelle di Lichess.
export function probabilita(l) {
  if (l.mate !== undefined) return l.mate > 0 ? 100 : 0;
  return 100 / (1 + Math.exp(-0.00368208 * l.cp));
}

export const GIUDIZI = {
  migliore: { nome: 'Mossa migliore', segno: '' },
  buona: { nome: 'Buona mossa', segno: '' },
  imprecisione: { nome: 'Imprecisione', segno: '?!' },
  errore: { nome: 'Errore', segno: '?' },
  grave: { nome: 'Errore grave', segno: '??' },
};

// Quanto vale la posizione n della partita per chi deve muovere, anche quando la partita è finita lì.
function probPosizione(c, righe) {
  if (c.isCheckmate()) return 0;
  if (c.isDraw() || !righe?.length) return 50;
  return probabilita(righe[0]);
}

// Giudizio di tutte le mosse. posizioni[k] = righe di Stockfish prima della mossa k (l'ultima: a fine partita).
export function giudica(mosse, posizioni) {
  const c = new Chess();
  let prima = probPosizione(c, posizioni[0]);
  return mosse.map((san, k) => {
    const m = c.move(san);
    const dopo = probPosizione(c, posizioni[k + 1]);
    const migliore = posizioni[k]?.[0]?.pv[0] === m.lan || c.isCheckmate();
    const calo = migliore ? 0 : Math.max(0, prima - (100 - dopo));
    const tipo = migliore ? 'migliore' : calo >= 15 ? 'grave' : calo >= 10 ? 'errore' : calo >= 5 ? 'imprecisione' : 'buona';
    const r = { tipo, calo, prima, dopo: 100 - dopo, chi: m.color };
    prima = dopo;
    return r;
  });
}

// ---------- Tattica ----------
// Quanto guadagna chi muove prendendo su una casa, contando tutte le riprese (0 = non conviene prendere).
function guadagno(c, casa) {
  const prese = c.moves({ verbose: true }).filter((m) => m.to === casa && m.captured);
  if (!prese.length) return 0;
  const m = prese.reduce((a, b) => (VALORE[b.piece] < VALORE[a.piece] ? b : a));
  const d = new Chess(c.fen());
  d.move(m);
  return Math.max(0, VALORE[m.captured] - guadagno(d, casa));
}

// Pezzi di `col` che l'altro può prendere con guadagno, se toccasse a lui. null: non si può dire (Re sotto scacco).
function inPresa(c, col) {
  const d = new Chess(c.fen());
  if (d.turn() === col) {
    if (d.inCheck()) return null;
    d.setTurn(altro(col));
  }
  return pezzi(d, col).filter((p) => p.type !== 'k' && guadagno(d, p.square) > 0);
}

// Pezzi avversari che la mossa attacca davvero: il Re, uno di maggior valore o uno indifeso.
function bersagli(c, casa, col) {
  const io = c.get(casa);
  return pezzi(c, altro(col)).filter((p) => c.attackers(p.square, col).includes(casa)
    && (p.type === 'k' || VALORE[p.type] > VALORE[io.type] || !c.attackers(p.square, altro(col)).length));
}

function materiale(c, col) {
  return c.board().flat().reduce((s, p) => s + (p && p.type !== 'k' ? (p.color === col ? 1 : -1) * VALORE[p.type] : 0), 0);
}

// Differenza di materiale per chi muove lungo il seguito. Si tiene il valore più prudente delle ultime due
// posizioni, perché il seguito può fermarsi a metà di uno scambio.
function bilancio(fen, pv) {
  const c = new Chess(fen), col = c.turn(), inizio = materiale(c, col), d = [0];
  for (const u of pv) { try { muovi(c, u); } catch { break; } d.push(materiale(c, col) - inizio); }
  const [a, b] = [d.at(-1), d.at(-2) ?? 0];
  return a > 0 && b > 0 ? Math.min(a, b) : a < 0 && b < 0 ? Math.max(a, b) : 0;
}

// Cosa ottiene una mossa. `riga` è la valutazione di Stockfish della mossa, se c'è; `precedente` l'ultima mossa giocata.
export function motivi(fen, uci, riga, precedente) {
  const c = new Chess(fen);
  const legali = c.moves().length, eraScacco = c.inCheck();
  const minacciati = inPresa(c, c.turn());
  const giaPresa = eraScacco ? [] : inPresa(c, altro(c.turn())).map((p) => p.square);
  const m = muovi(c, uci), io = m.color, out = [];

  if (c.isCheckmate()) return ['Dà scacco matto.'];
  if (c.isDraw()) return [c.isStalemate() ? "Dà stallo: l'avversario non ha mosse e la partita è patta." : 'Porta alla patta.'];
  if (legali === 1) out.push("Era l'unica mossa legale.");
  if (riga?.mate > 0) out.push(`Porta al matto in ${riga.mate}.`);
  if (m.promotion) out.push(`Promuove il pedone: diventa ${NOME[m.promotion].replace(/^(il |la |l')/, '')}.`);

  const perso = guadagno(c, m.to);
  if (m.captured) {
    const netto = VALORE[m.captured] - perso;
    const presa = `${NOME[m.captured]} in ${m.to}`;
    if (precedente?.captured && precedente.to === m.to) out.push(`Riprende ${presa}, che aveva appena catturato.`);
    else if (!perso) out.push(`Cattura ${presa}: l'avversario non può riprendere con guadagno.`);
    else if (netto > 0) out.push(`Cattura ${presa}: contando le riprese, lo scambio è in guadagno.`);
    else if (netto === 0) out.push(`Cambia ${NOME[m.piece]} con ${presa}: scambio alla pari.`);
    else out.push(`Sacrifica materiale: cattura ${presa}, ma contando le riprese cede più di quanto prende.`);
  } else if (perso) out.push(`Espone ${NOME[m.promotion ?? m.piece]} in ${m.to} alla cattura.`);

  if (m.isKingsideCastle() || m.isQueensideCastle()) out.push('Arrocca: mette il re più al sicuro e porta in gioco la torre.');
  if (eraScacco) out.push('Risponde allo scacco.');

  const colpiti = perso ? [] : bersagli(c, m.to, io);
  if (colpiti.length > 1) out.push(`Attacca insieme ${elenca(colpiti.map(inCasa))}.`);
  else {
    if (c.inCheck()) out.push('Dà scacco.');
    const nuove = (inPresa(c, altro(io)) ?? []).filter((p) => !giaPresa.includes(p.square));
    if (nuove.length && !perso) out.push(`Minaccia di catturare ${elenca(nuove.map(inCasa))}.`);
  }

  if (minacciati?.length && !eraScacco) {
    const ancora = inPresa(c, io).map((p) => p.square);
    if (!m.captured && minacciati.some((p) => p.square === m.from) && !perso) out.push(`Mette in salvo ${NOME[m.piece]}, che era sotto attacco in ${m.from}.`);
    const salvati = minacciati.filter((p) => p.square !== m.from && !ancora.includes(p.square));
    if (salvati.length) out.push(`Protegge ${elenca(salvati.map(inCasa))}.`);
  }

  // Principi generali: solo se la mossa non perde materiale.
  if (!perso) {
    const casaBase = io === 'w' ? '1' : '8';
    const colonna = c.board().flat().filter((p) => p && p.type === 'p' && p.square[0] === m.to[0]);
    if ('nb'.includes(m.piece) && m.from[1] === casaBase && m.to[1] !== casaBase && c.moveNumber() <= 15) out.push(`Sviluppa ${NOME[m.piece]}, che era ancora nella casa di partenza.`);
    if (m.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(m.to) && c.moveNumber() <= 12) out.push('Occupa il centro con un pedone.');
    if (m.piece === 'r' && !colonna.length && m.from[0] !== m.to[0]) out.push(`Porta la torre sulla colonna ${m.to[0]}, che è aperta.`);
    if (m.piece === 'p' && !m.promotion && passato(c, m.to, io)) out.push('Spinge un pedone passato: nessun pedone avversario può più fermarlo.');
  }
  return out;
}

function passato(c, casa, col) {
  const f = casa.charCodeAt(0), r = Number(casa[1]);
  return !pezzi(c, altro(col)).some((p) => p.type === 'p' && Math.abs(p.square.charCodeAt(0) - f) <= 1
    && (col === 'w' ? Number(p.square[1]) > r : Number(p.square[1]) < r));
}

// ---------- Spiegazione di una mossa ----------
const seguito = (fen, pv, n = 6) => uciInSan(fen, pv, n).map(italiano).join(' ');

// k: indice della mossa (0 = la prima). Restituisce i pezzi di testo già pronti, in italiano.
export function spiega(mosse, posizioni, k, giudizi = giudica(mosse, posizioni)) {
  const c = new Chess();
  let precedente = null;
  for (const s of mosse.slice(0, k)) precedente = c.move(s);
  const prima = c.fen();
  const m = c.move(mosse[k]);
  const dopo = c.fen();
  const g = giudizi[k];
  const righe = posizioni[k] ?? [], risposta = posizioni[k + 1]?.[0];
  const sbagliata = g.calo >= 5;

  const perche = motivi(prima, m.lan, righe.find((l) => l.pv[0] === m.lan), precedente);
  const problemi = [];
  if (sbagliata) {
    if (righe[0]?.mate > 0 && !(risposta?.mate < 0)) problemi.push(`C'era un matto in ${righe[0].mate} e qui sfugge.`);
    if (risposta?.mate > 0) problemi.push(`Permette all'avversario il matto in ${risposta.mate}.`);
    if (giudizi[k - 1]?.calo >= 10) problemi.push("L'avversario aveva appena sbagliato: questa mossa non ne approfitta fino in fondo.");
    if (risposta && !(risposta.mate > 0)) {
      // Si parte da prima della mossa, così ciò che la mossa stessa ha catturato è già contato.
      const b = -bilancio(prima, [m.lan, ...risposta.pv]);
      if (b > 0) problemi.push(`Nel seguito previsto costa materiale: circa ${b} ${b === 1 ? 'punto' : 'punti'} (pedone 1, cavallo e alfiere 3, torre 5, donna 9).`);
    }
  }
  let punizione = null;
  if (sbagliata && risposta) {
    punizione = { mossa: seguito(dopo, risposta.pv, 1), motivi: motivi(dopo, risposta.pv[0], risposta, m), seguito: seguito(dopo, risposta.pv) };
    if (!problemi.length && !punizione.motivi.length) problemi.push('Nessun colpo immediato: la posizione peggiora poco a poco. Guarda il seguito.');
  }
  // Se la mossa giocata è già la migliore, le altre righe sono le alternative possibili.
  const alternative = righe.filter((l) => l.pv[0] !== m.lan).map((l) => ({
    uci: l.pv[0], mossa: seguito(prima, l.pv, 1), punti: testoPunteggio(l),
    motivi: motivi(prima, l.pv[0], l, precedente), seguito: seguito(prima, l.pv),
  }));
  if (!perche.length) perche.push(sbagliata ? 'Non ottiene niente di concreto.' : 'Mossa di posizione: non riconosco un motivo tattico preciso.');
  return { ...g, ...GIUDIZI[g.tipo], mossa: italiano(m.san), perche, problemi, punizione, alternative };
}

// ---------- Domanda per Claude ----------
export function domanda(mosse, posizioni, k, colore) {
  const c = new Chess();
  for (const s of mosse.slice(0, k)) c.move(s);
  const fen = c.fen(), chi = c.turn();
  const numerate = mosse.slice(0, k + 1).map((s, j) => (j % 2 ? s : `${j / 2 + 1}. ${s}`)).join(' ');
  const riga = (f, l) => `- ${uciInSan(f, l.pv, 8).join(' ')} (${testoPunteggio(l)} per chi muove)`;
  c.move(mosse[k]);
  const nome = (x) => (x === 'w' ? 'Bianco' : 'Nero');
  const dopo = posizioni[k + 1]?.[0];
  return [
    `Sto imparando a giocare a scacchi. Giocavo col ${nome(colore)}. Spiegami in italiano semplice questa mossa ${chi === colore ? 'mia' : "dell'avversario"}: ${mosse[k]} (mossa ${Math.floor(k / 2) + 1} del ${nome(chi)}).`,
    '',
    `Partita fin qui: ${numerate}`,
    `Posizione prima della mossa (FEN): ${fen}`,
    '',
    'Mosse migliori secondo Stockfish in quella posizione:',
    ...(posizioni[k] ?? []).map((l) => riga(fen, l)),
    ...(dopo ? ['', `Risposta migliore dopo ${mosse[k]}:`, riga(c.fen(), dopo)] : []),
    '',
    "Dimmi: qual era l'idea della mossa, perché è buona o sbagliata, cosa era meglio fare e perché, e quale regola generale posso ricordare. Basati sulle righe di Stockfish qui sopra: se una cosa non la sai con certezza, dillo.",
  ].join('\n');
}

// Funzioni pure, senza DOM: si provano con `node test.mjs`.
import { Chess } from './lib/chess.js';

// Una riga "info" di Stockfish -> { n, cp | mate, pv[] } oppure null.
export function leggiInfo(riga) {
  if (!riga.startsWith('info') || !riga.includes(' pv ')) return null;
  const sc = / score (cp|mate) (-?\d+)/.exec(riga);
  if (!sc) return null;
  return {
    n: Number(/ multipv (\d+)/.exec(riga)?.[1] ?? 1),
    depth: Number(/ depth (\d+)/.exec(riga)?.[1] ?? 0),
    [sc[1]]: Number(sc[2]),
    pv: riga.split(' pv ')[1].trim().split(' '),
  };
}

// Sequenza UCI (e2e4 ...) -> SAN (e4 ...) a partire da una posizione FEN.
export function uciInSan(fen, pv, max = 4) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, max)) {
    try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); }
    catch { break; }
  }
  return out;
}

// SAN inglese -> italiana (Nf3 -> Cf3, e8=Q -> e8=D). In un passaggio solo, così R->T e K->R non si pestano.
// Solo per mostrare: le mosse salvate restano in inglese perché chess.js legge quelle.
const ITA = { K: 'R', Q: 'D', R: 'T', B: 'A', N: 'C' };
export const italiano = (san) => san.replace(/[KQRBN]/g, (c) => ITA[c]);

// Punteggio dal punto di vista di chi muove, in testo.
export function testoPunteggio(l) {
  if (l.mate !== undefined) return l.mate > 0 ? `Matto in ${l.mate}` : `Subisci matto in ${-l.mate}`;
  const v = l.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

// Quota della barra (0..1) a favore di chi muove.
export function quota(l) {
  if (l.mate !== undefined) return l.mate > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-l.cp / 250));
}

// Ricostruisce una partita dalle mosse salvate (SAN), fino all'indice dato.
export function ricostruisci(mosse, fino = mosse.length) {
  const c = new Chess();
  for (const m of mosse.slice(0, fino)) c.move(m);
  return c;
}

// Esito dal punto di vista di chi usa l'app. fine: 'vinta' | 'persa' | 'patta' se dichiarato a mano.
const A_MANO = { vinta: 'Vinta per abbandono', persa: 'Persa per abbandono', patta: "Patta d'accordo" };
export function risultato(c, colore, fine) {
  if (fine) return A_MANO[fine];
  if (c.isCheckmate()) return c.turn() === colore ? 'Persa per scacco matto' : 'Vinta per scacco matto';
  if (c.isDraw()) return 'Patta';
  return 'In corso';
}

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

// ---------- Livelli di forza ----------
// Quante mosse chiedere a Stockfish per livello: più candidate servono per scegliere una mossa non migliore.
// A 0 ne servono molte: nelle posizioni tranquille le prime 8 sono tutte entro pochi decimi e un errore vero non c'è.
export const MULTIPV = { 100: 3, 50: 5, 0: 24 };

// Valore di una riga in centesimi di pedone, per chi muove. Un matto vale più di ogni vantaggio, e prima arriva meglio è.
export function valore(l) {
  if (l.mate !== undefined) return l.mate > 0 ? 100000 - l.mate * 100 : -100000 - l.mate * 100;
  return l.cp;
}

// Una a caso, con probabilità proporzionale al peso.
function aCaso(voci, peso, rnd) {
  const tot = voci.reduce((s, v) => s + peso(v), 0);
  let x = rnd() * tot;
  for (const v of voci) { x -= peso(v); if (x < 0) return v; }
  return voci.at(-1);
}

// Indice della riga da consigliare (nelle linee di Stockfish, ordinate dalla migliore).
// 100: la migliore. 50: buona ma non la migliore. 0: dilettante, con errori piccoli.
export function scegliMossa(linee, livello, rnd = Math.random) {
  const righe = linee.map((l, i) => l && { i, l }).filter(Boolean);
  if (!righe.length || livello === 100) return righe[0]?.i ?? 0;
  const migliore = righe[0];
  // Con un matto in mano non si fanno regali: lo si dà e basta.
  if (migliore.l.mate > 0) return migliore.i;
  const best = valore(migliore.l);
  const altre = righe.slice(1).map((r) => ({ ...r, perdita: best - valore(r.l) }))
    // Mai una mossa che porta a subire matto, se la migliore non lo subisce.
    .filter((r) => !(r.l.mate < 0) || migliore.l.mate < 0);

  if (livello === 50) {
    if (rnd() < 0.25) return migliore.i;               // ogni tanto la trova anche un giocatore vero
    const buone = altre.filter((r) => r.perdita <= 70);
    if (!buone.length) return migliore.i;              // una sola mossa buona: si gioca quella
    return aCaso(buone, (r) => Math.max(10, 80 - r.perdita), rnd).i;
  }

  // Livello 0: circa una mossa su 3 è un errore da 0,5-2 pedoni, mai oltre 2,5.
  if (rnd() < 1 / 3) {
    const errori = altre.filter((r) => r.perdita >= 50 && r.perdita <= 200);
    if (errori.length) return aCaso(errori, () => 1, rnd).i;
    const piccoli = altre.filter((r) => r.perdita > 0 && r.perdita <= 250);
    if (piccoli.length) return piccoli.at(-1).i;      // il più grosso fra quelli ammessi
  }
  const normali = altre.filter((r) => r.perdita <= 50);
  if (!normali.length) return migliore.i;
  return aCaso(normali, (r) => Math.max(10, 60 - r.perdita), rnd).i;
}

// Livello di una partita in Auto: dopo 3 vittorie di fila (partite concluse, dalla più recente) si gioca a 0.
export function livelloAuto(partite, escludi) {
  let fila = 0;
  for (const p of partite) {
    if (p.id === escludi) continue;
    const t = tipoEsito(p.esito);
    if (!t) continue;                     // partite lasciate a metà: non contano
    if (t !== 'vinta') break;
    fila++;
  }
  return fila >= 3 ? 0 : 50;
}

// 'Vinta per scacco matto' -> 'vinta'; 'In corso' -> null.
export function tipoEsito(esito = '') {
  if (esito.startsWith('Vinta')) return 'vinta';
  if (esito.startsWith('Persa')) return 'persa';
  if (esito.startsWith('Patta')) return 'patta';
  return null;
}

// Conteggi di vinte/perse/patte, in totale e per livello. Le partite di prima dei livelli erano tutte a 100.
export function riepilogo(partite) {
  const vuoto = () => ({ vinta: 0, persa: 0, patta: 0 });
  const r = { totale: vuoto(), livelli: { 100: vuoto(), 50: vuoto(), 0: vuoto() } };
  for (const p of partite) {
    const t = tipoEsito(p.esito);
    if (!t) continue;
    r.totale[t]++;
    r.livelli[p.livello ?? 100][t]++;
  }
  return r;
}

// Esito dal punto di vista di chi usa l'app. fine: 'vinta' | 'persa' | 'patta' se dichiarato a mano.
const A_MANO = { vinta: 'Vinta per abbandono', persa: 'Persa per abbandono', patta: "Patta d'accordo" };
export function risultato(c, colore, fine) {
  if (fine) return A_MANO[fine];
  if (c.isCheckmate()) return c.turn() === colore ? 'Persa per scacco matto' : 'Vinta per scacco matto';
  if (c.isDraw()) return 'Patta';
  return 'In corso';
}

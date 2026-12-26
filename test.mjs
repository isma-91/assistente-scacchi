// Autoverifica della logica: node test.mjs
import assert from 'node:assert/strict';
import { leggiInfo, uciInSan, testoPunteggio, quota, ricostruisci, risultato, italiano, valore, scegliMossa, livelloAuto, tipoEsito, riepilogo } from './logica.js';
import { probabilita, giudica, motivi, spiega, domanda } from './spiega.js';

assert.equal(italiano('Nf3'), 'Cf3');
assert.equal(italiano('Rxe8+'), 'Txe8+');
assert.equal(italiano('Kg1'), 'Rg1');
assert.equal(italiano('Bxc6'), 'Axc6');
assert.equal(italiano('Qh4#'), 'Dh4#');
assert.equal(italiano('a8=Q+'), 'a8=D+');
assert.equal(italiano('O-O'), 'O-O');
assert.equal(italiano('exd5'), 'exd5');

const riga = 'info depth 14 seldepth 20 multipv 2 score cp -35 nodes 1 nps 1 time 9 pv e7e5 g1f3 b8c6';
assert.deepEqual(leggiInfo(riga), { n: 2, depth: 14, cp: -35, pv: ['e7e5', 'g1f3', 'b8c6'] });
assert.equal(leggiInfo('info depth 3 score mate -2 pv h7h6').mate, -2);
assert.equal(leggiInfo('info string NNUE ok'), null);
assert.equal(leggiInfo('bestmove e2e4'), null);

const dopoE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
assert.deepEqual(uciInSan(dopoE4, ['e7e5', 'g1f3', 'b8c6']), ['e5', 'Nf3', 'Nc6']);
assert.deepEqual(uciInSan(dopoE4, ['e7e5', 'zzzz']), ['e5']);           // mossa rotta: si ferma
assert.deepEqual(uciInSan('7k/P7/8/8/8/8/8/K7 w - - 0 1', ['a7a8q']), ['a8=Q+']); // promozione

assert.equal(testoPunteggio({ cp: 120 }), '+1.2');
assert.equal(testoPunteggio({ cp: -35 }), '-0.3');
assert.equal(testoPunteggio({ mate: 3 }), 'Matto in 3');
assert.equal(testoPunteggio({ mate: -1 }), 'Subisci matto in 1');
assert.equal(quota({ cp: 0 }), 0.5);
assert.ok(quota({ cp: 300 }) > 0.7 && quota({ cp: -300 }) < 0.3);

const matto = ricostruisci(['f3', 'e5', 'g4', 'Qh4#']);
assert.equal(risultato(matto, 'b'), 'Vinta per scacco matto');   // giocavo col Nero
assert.equal(risultato(matto, 'w'), 'Persa per scacco matto');
assert.equal(risultato(ricostruisci(['e4']), 'w'), 'In corso');
assert.equal(risultato(ricostruisci(['e4']), 'w', 'vinta'), 'Vinta per abbandono');
assert.equal(risultato(ricostruisci(['e4']), 'b', 'persa'), 'Persa per abbandono');
assert.equal(risultato(ricostruisci(['e4']), 'w', 'patta'), "Patta d'accordo");
assert.equal(ricostruisci(['e4', 'e5', 'Nf3'], 1).history().length, 1);

// ---------- Livelli ----------
const fisso = (...v) => { let k = 0; return () => v[k++ % v.length]; };   // numeri "a caso" decisi dal test
const L = (...cp) => cp.map((c) => (typeof c === 'object' ? c : { cp: c, pv: ['e2e4'] }));

assert.equal(valore({ mate: 1 }) > valore({ mate: 3 }), true);
assert.equal(valore({ mate: -1 }) < valore({ mate: -5 }), true);
assert.equal(valore({ mate: -5 }) < valore({ cp: -2000 }), true);

// 100: sempre la migliore
assert.equal(scegliMossa(L(50, 40, 30), 100, fisso(0.9)), 0);
// 50: con 0.1 (<0.25) dà la migliore
assert.equal(scegliMossa(L(50, 40, 30), 50, fisso(0.1)), 0);
// 50: altrimenti una diversa entro 0,7 pedoni
for (const r of [0.3, 0.5, 0.99]) {
  const i = scegliMossa(L(50, 40, 30, -100, -300), 50, fisso(0.5, r));
  assert.ok(i === 1 || i === 2, `50 con ${r} -> ${i}`);
}
// 50: una sola mossa buona -> quella
assert.equal(scegliMossa(L(100, -200, -300), 50, fisso(0.9, 0.5)), 0);
// 50 e 0: matto in mano -> si dà
assert.equal(scegliMossa(L({ mate: 2, pv: [] }, 300), 50, fisso(0.9, 0.5)), 0);
assert.equal(scegliMossa(L({ mate: 2, pv: [] }, 300), 0, fisso(0.1, 0.5)), 0);
// 50: mai una mossa che fa subire matto
assert.equal(scegliMossa(L(0, { mate: -3, pv: [] }), 50, fisso(0.9, 0.5)), 0);

// 0: errore (0.1 < 1/3) fra 0,5 e 2 pedoni
for (const r of [0, 0.5, 0.99]) {
  const i = scegliMossa(L(100, 80, 40, -20, -150, -400, -900), 0, fisso(0.1, r));
  assert.ok(i === 2 || i === 3, `errore con ${r} -> ${i}`);   // perdite 0,6 e 1,2 pedoni
}
// 0: errore richiesto ma nessuno fra 0,5 e 2 -> il più grosso entro 2,5 pedoni
assert.equal(scegliMossa(L(100, 90, -140, -500), 0, fisso(0.1, 0.5)), 2);   // perdita 2,4: sotto il tetto
// 0: mai oltre 2,5 pedoni
assert.equal(scegliMossa(L(100, -300, -600), 0, fisso(0.1, 0.5)), 0);
// 0: mossa normale (0.9) -> entro mezzo pedone e non la migliore
for (const r of [0, 0.5, 0.99]) {
  const i = scegliMossa(L(100, 80, 60, -100), 0, fisso(0.9, r));
  assert.ok(i === 1 || i === 2, `normale con ${r} -> ${i}`);
}
// linee con buchi (Stockfish non ha ancora mandato tutte le righe)
assert.equal(scegliMossa([undefined, { cp: 10, pv: [] }], 50, fisso(0.9, 0.5)), 1);

// Auto
const P = (...e) => e.map((esito, k) => ({ id: k + 1, esito }));
assert.equal(livelloAuto(P('Vinta per scacco matto', 'Vinta per abbandono', 'Vinta per scacco matto')), 0);
assert.equal(livelloAuto(P('Vinta per scacco matto', 'Patta', 'Vinta per scacco matto', 'Vinta')), 50);
assert.equal(livelloAuto(P('In corso', 'Vinta', 'Vinta', 'Vinta')), 0);         // quella a metà non conta
assert.equal(livelloAuto(P('Vinta', 'Vinta', 'Vinta'), 1), 50);                 // la partita in corso si esclude
assert.equal(livelloAuto([]), 50);

// Riepilogo
assert.equal(tipoEsito("Patta d'accordo"), 'patta');
assert.equal(tipoEsito('In corso'), null);
const rr = riepilogo([{ esito: 'Vinta', livello: 0 }, { esito: 'Persa per abbandono', livello: 0 }, { esito: 'Vinta' }, { esito: 'In corso', livello: 50 }]);
assert.deepEqual(rr.totale, { vinta: 2, persa: 1, patta: 0 });
assert.deepEqual(rr.livelli[0], { vinta: 1, persa: 1, patta: 0 });
assert.deepEqual(rr.livelli[100], { vinta: 1, persa: 0, patta: 0 });

// ---------- Spiegazioni ----------
assert.equal(probabilita({ cp: 0 }), 50);
assert.equal(probabilita({ mate: -2 }), 0);
const fenDopo = (...m) => ricostruisci(m).fen();
const dice = (v, re) => assert.ok(v.some((t) => re.test(t)), `${re} non trovata in: ${v.join(' | ')}`);
const nonDice = (v, re) => assert.ok(!v.some((t) => re.test(t)), `${re} di troppo in: ${v.join(' | ')}`);

const R = (cp, ...pv) => [{ n: 1, cp, pv }];
const trappola = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5'];
dice(motivi(fenDopo(...trappola), 'd8g5'), /Attacca insieme .*(cavallo in e5.*pedone in g2|pedone in g2.*cavallo in e5)/);
dice(motivi(fenDopo('f3', 'e5', 'g4'), 'd8h4'), /scacco matto/);
dice(motivi(fenDopo('e4', 'e5'), 'g1f3'), /Sviluppa il cavallo/);
dice(motivi(fenDopo('e4', 'e5'), 'g1f3'), /Minaccia di catturare il pedone in e5/);
dice(motivi(fenDopo('e4', 'e5'), 'd1h5'), /pedone in e5/);
dice(motivi(fenDopo('e4', 'd5'), 'd1g4'), /Espone la donna in g4 alla cattura/);        // l'alfiere in c8 prende la donna
dice(motivi(fenDopo('e4', 'd5', 'exd5'), 'd8d5'), /Cattura il pedone in d5/);
dice(motivi(fenDopo('e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'), 'b5c6'), /alla pari/);
dice(motivi(fenDopo('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'), 'e1g1'), /Arrocca/);
nonDice(motivi(fenDopo('e4'), 'a7a6'), /Minaccia|Attacca|Cattura|Protegge/);
dice(motivi('7k/P7/8/8/8/8/8/K7 w - - 0 1', 'a7a8q'), /Promuove il pedone: diventa donna/);

// Il pedone preso in e5 va scalato dal cavallo perso dopo: 3 - 1 - 1 (f7) = 1 punto, non 2.
const posT = [...trappola.slice(0, 6).map(() => R(30, 'a2a3')), R(100, 'f3d4'), R(90, 'd8g5', 'c4f7', 'e8d8', 'e1g1', 'g5e5', 'd2d3')];
dice(spiega(trappola, posT, 6).problemi, /circa 1 punto /);

// Giudizi: matto subìto = errore grave; la mossa uguale alla prima riga = migliore; il matto dato non ha righe dopo.
const barbiere = ['f3', 'e5', 'g4', 'Qh4#'];
const pos = [R(30, 'e2e4'), R(60, 'e7e5'), R(-70, 'd2d4'), [{ n: 1, mate: 1, pv: ['d8h4'] }], []];
assert.deepEqual(giudica(barbiere, pos).map((g) => g.tipo), ['imprecisione', 'migliore', 'grave', 'migliore']);
const s3 = spiega(barbiere, pos, 2);
dice(s3.problemi, /Permette all'avversario il matto in 1/);
assert.equal(s3.punizione.mossa, 'Dh4#');
assert.equal(s3.alternative[0].mossa, 'd4');
assert.match(domanda(barbiere, pos, 2, 'w'), /mossa mia: g4 \(mossa 2 del Bianco\)/);

console.log('OK, tutti i controlli passano');

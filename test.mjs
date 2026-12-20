// Autoverifica della logica: node test.mjs
import assert from 'node:assert/strict';
import { leggiInfo, uciInSan, testoPunteggio, quota, ricostruisci, risultato, italiano } from './logica.js';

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

console.log('OK, tutti i controlli passano');

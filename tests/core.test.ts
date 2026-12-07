import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGES, challengeForDay, challengeById, dayNumberFor, EPOCH_UTC } from '../src/shared/core/challenges';
import { evaluate, combineScores } from '../src/shared/core/engine';
import { encodeRoute, decodeRoute } from '../src/shared/core/codec';
import type { Route } from '../src/shared/core/types';

const river = CHALLENGES[0]!;

test('River Run witness scores 79 (spec worked example)', () => {
  const ev = evaluate(river, river.witness);
  assert.equal(ev.valid, true, ev.error?.message);
  assert.deepEqual(ev.riders.map((r) => r.score), [100, 65, 100]);
  assert.equal(ev.score, 79);
  assert.equal(ev.stats.cost, 145);
  assert.equal(ev.stats.length, 12);
  assert.equal(ev.stats.peakSpeed, 4);
  assert.equal(ev.stats.maxHeight, 1);
});

test('replacing the loop with a straight scores 76 at cost 118', () => {
  const r: Route = river.witness.map((p) => (p.type === 'loop' ? { ...p, type: 'straight' } : p));
  const ev = evaluate(river, r);
  assert.equal(ev.valid, true, ev.error?.message);
  assert.deepEqual(ev.riders.map((x) => x.score), [60, 100, 100]);
  assert.equal(ev.score, 76);
  assert.equal(ev.stats.cost, 118);
});

test('score formula uses integer floor', () => {
  assert.equal(combineScores([100, 65, 100]), 79);
  assert.equal(combineScores([100, 100, 100]), 100);
  assert.equal(combineScores([0, 0, 0]), 0);
});

test('open circuit is rejected with the open cell', () => {
  const ev = evaluate(river, river.witness.slice(0, 5));
  assert.equal(ev.valid, false);
  assert.equal(ev.error?.code, 'open');
  assert.equal(ev.score, 0);
});

test('loop entered too slowly is rejected at the loop', () => {
  // Remove the drop: speed stays 2 into the loop.
  const r: Route = river.witness.map((p) => (p.type === 'drop' ? { ...p, type: 'straight' } : p));
  const ev = evaluate(river, r);
  assert.equal(ev.valid, false);
  // Height never returns to 0 → still flagged; loop check happens first along the route.
  assert.equal(ev.error?.code, 'loop-slow');
  assert.equal(ev.error?.x, 4);
  assert.equal(ev.error?.y, 3);
});

test('arriving too fast is rejected', () => {
  const r: Route = river.witness.map((p) => (p.type === 'brake' ? { ...p, type: 'straight' } : p));
  const ev = evaluate(river, r);
  assert.equal(ev.valid, false);
  assert.equal(ev.error?.code, 'approach');
});

test('wrong-way lift is rejected', () => {
  const r: Route = river.witness.map((p) => (p.type === 'lift' ? { ...p, rot: 3 } : p));
  const ev = evaluate(river, r);
  assert.equal(ev.error?.code, 'mismatch');
});

test('stray pieces, duplicates, blocked cells and budget are rejected', () => {
  assert.equal(evaluate(river, [...river.witness, { x: 0, y: 2, type: 'straight', rot: 0 }]).error?.code, 'stray');
  assert.equal(evaluate(river, [...river.witness, { x: 3, y: 1, type: 'straight', rot: 1 }]).error?.code, 'dup');
  assert.equal(evaluate(river, [...river.witness, { x: 0, y: 4, type: 'straight', rot: 1 }]).error?.code, 'blocked');
  const pricey: Route = river.witness.map((p) => (p.type === 'straight' ? { ...p, type: 'loop' } : p));
  assert.equal(evaluate(river, pricey).valid, false);
});

test('route codec round-trips and rejects junk', () => {
  const s = encodeRoute(river.witness);
  const back = decodeRoute(s);
  assert.ok(back);
  assert.equal(encodeRoute(back), s);
  assert.equal(evaluate(river, back).score, 79);
  assert.equal(decodeRoute('zz'), null);
  assert.equal(decodeRoute('11X1'), null);
  assert.equal(decodeRoute(42), null);
});

test('every hand-authored witness is valid and below 100', () => {
  for (const ch of CHALLENGES) {
    const ev = evaluate(ch, ch.witness);
    assert.equal(ev.valid, true, `${ch.id}: ${ev.error?.message}`);
    assert.ok(ev.score < 100, `${ch.id} trivially perfect`);
  }
});

test('remix days stay solvable and resolvable by id', () => {
  for (let d = 8; d < 40; d++) {
    const ch = challengeForDay(d);
    assert.equal(evaluate(ch, ch.witness).valid, true);
    assert.equal(challengeById(ch.id)?.id, ch.id);
    assert.equal(new Set(ch.riders.map((r) => r.id)).size, 3);
  }
});

test('day numbering starts at the epoch', () => {
  assert.equal(dayNumberFor(EPOCH_UTC), 1);
  assert.equal(dayNumberFor(EPOCH_UTC + 86_400_000 * 3 + 5), 4);
  assert.equal(dayNumberFor(EPOCH_UTC - 1), 1);
});

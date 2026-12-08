import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAW_CHALLENGES, challengeForDay, publicChallenge } from '../src/shared/core/challenges';
import { encodeDraw, decodeDraw, isClosed, clampPoint, buildDrawPath, stationEntry } from '../src/shared/core/draw';
import { simulateDraw } from '../src/shared/core/drawSim';

const ch = DRAW_CHALLENGES[0]!;
const witness = () => decodeDraw(ch.drawWitness)!;

test('draw codes round-trip and reject junk', () => {
  const pts = witness();
  assert.deepEqual(decodeDraw(encodeDraw(pts)), pts);
  assert.equal(decodeDraw('!!'), null);
  assert.equal(decodeDraw(42), null);
  assert.equal(decodeDraw('A'.repeat(3 * 500)), null);
});

test('hand-set tilt round-trips and only appears when used', () => {
  const pts = witness().map((p, i) => (i === 3 ? { ...p, b: -45 } : i === 5 ? { ...p, b: 90 } : p));
  const code = encodeDraw(pts);
  assert.ok(code.startsWith('~'));
  assert.deepEqual(decodeDraw(code), pts);
  assert.ok(!encodeDraw(witness()).startsWith('~'));
  assert.equal(decodeDraw('~AAA'), null);
  assert.equal(decodeDraw('~AAA!'), null);
  assert.equal(clampPoint(ch, { x: 1, z: 1, h: 0, b: 200 }).b, 90);
  assert.equal(clampPoint(ch, { x: 1, z: 1, h: 0, b: 22 }).b, 15);
});

test('tilt changes the banking and the ride, and stays deterministic', () => {
  const pts = witness();
  const auto = buildDrawPath(ch, pts);
  const flat = pts.map((p) => ({ ...p, b: 0 }));
  const flatPath = buildDrawPath(ch, flat);
  // Flat on every dot: far fewer banked samples than the automatic track.
  const banked = (path: typeof auto) => path.ups.filter((u) => u.y < 0.99).length;
  assert.ok(banked(auto) > 10);
  assert.ok(banked(flatPath) < banked(auto) / 2, `${banked(flatPath)} vs ${banked(auto)}`);
  // Hard over the wrong way on every point: the riders are thrown out.
  const wild = pts.map((p) => ({ ...p, b: 90 }));
  const wild2 = pts.map((p) => ({ ...p, b: -90 }));
  assert.ok(!simulateDraw(ch, wild).ok || !simulateDraw(ch, wild2).ok);
  assert.deepEqual(simulateDraw(ch, flat), simulateDraw(ch, flat));
});

test('points outside the park are clamped in', () => {
  const p = clampPoint(ch, { x: -9, z: 99, h: 12 });
  assert.ok(p.x >= -0.5 && p.z <= ch.terrain.height - 0.5 && p.h <= 4);
});

test('a circuit is closed only near the station entry', () => {
  const pts = witness();
  assert.ok(isClosed(ch, pts));
  assert.ok(!isClosed(ch, pts.slice(0, -2)));
  assert.equal(simulateDraw(ch, pts.slice(0, -2)).ok, false);
});

test('the first climb is a chain lift', () => {
  const path = buildDrawPath(ch, witness());
  assert.equal(path.types[1], 'lift');
});

test('every daily park has a clean witness that hits all orbs', () => {
  assert.ok(DRAW_CHALLENGES.length >= 8);
  for (const c of DRAW_CHALLENGES) {
    const r = simulateDraw(c, decodeDraw(c.drawWitness)!);
    assert.ok(r.ok, `${c.id}: ${r.message}`);
    assert.ok(r.orbs.length === c.orbs!.length && r.orbs.every(Boolean));
  }
  const remix = challengeForDay(DRAW_CHALLENGES.length + 3);
  assert.ok(simulateDraw(remix, decodeDraw(remix.drawWitness)!).ok);
});

test('rides are deterministic', () => {
  const a = simulateDraw(ch, witness());
  const b = simulateDraw(ch, witness());
  assert.deepEqual(a, b);
});

test('a climb above the lift peak rolls back or fails', () => {
  const pts = witness();
  const e = stationEntry(ch);
  const peakAt = pts.reduce((b, p, i) => (p.h > pts[b]!.h ? i : b), 0);
  // A second, higher hill late in the ride: the train cannot get over it.
  const late = Math.max(peakAt + 2, pts.length - 3);
  const bad = pts.map((p, i) => (i === late ? { ...p, h: 4 } : p));
  bad[peakAt] = { ...bad[peakAt]!, h: 1 };
  bad[bad.length - 1] = e;
  assert.equal(simulateDraw(ch, bad).ok, false);
});

test('a track along the ground through rocks crashes', () => {
  const rocky = DRAW_CHALLENGES.find((c) => c.terrain.rows.join('').includes('#'));
  if (!rocky) return;
  const y = rocky.terrain.rows.findIndex((r) => r.includes('#'));
  const x = rocky.terrain.rows[y]!.indexOf('#');
  const pts = decodeDraw(rocky.drawWitness)!.map((p) => ({ ...p, h: 0 }));
  pts.splice(1, 0, { x, z: y, h: 0 });
  const r = simulateDraw(rocky, pts);
  assert.equal(r.ok, false);
});

test('the public park hides the witness', () => {
  assert.equal(publicChallenge(ch).drawWitness, undefined);
});

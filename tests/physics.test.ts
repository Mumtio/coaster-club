// Physics Handbook p.13 regression set, plus the game's own guarantees:
// every legal ride rides clean, every physical rule error fails for real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGES, challengeForDay } from '../src/shared/core/challenges';
import { evaluate } from '../src/shared/core/engine';
import type { Challenge, PieceType, Route, TileTrace } from '../src/shared/core/types';
import { TrainPath, TILE } from '../src/client/game/track';
import { PHYS, RideSim, crashPlan, flightStep, railLoads, type Body, type PathLike } from '../src/client/game/physics';

const near = (a: number, b: number, tol: number, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ±${tol}, got ${a}`);

function ride(ch: Challenge, tiles: TileTrace[], closed: boolean, fps?: number) {
  const sim = new RideSim(new TrainPath(ch, tiles), tiles.map((t) => t.type), { closed, start: TILE * 0.78 });
  let guard = 0;
  while (!sim.done && guard++ < 200000) {
    if (fps) sim.advance(1 / fps);
    else sim.step();
  }
  return sim;
}

/** Straight line track in world units, one tile. */
function line(from: [number, number, number], to: [number, number, number], n = 200): PathLike {
  const pts = [];
  const ups = [];
  const cum = [];
  const tileAtSample = [];
  const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    pts.push({ x: from[0] + (to[0] - from[0]) * u, y: from[1] + (to[1] - from[1]) * u, z: from[2] + (to[2] - from[2]) * u });
    ups.push({ x: 0, y: 1, z: 0 });
    cum.push(d * u);
    tileAtSample.push(0);
  }
  return { pts, ups, cum, tileAtSample, tileStart: [0], length: d };
}

const W = (PHYS.CAR_MASS * PHYS.G) / 1000; // one car's weight, kN

test('20 m drop from rest reaches 19.81 m/s', () => {
  const S = PHYS.SCALE;
  // 45° incline, long enough that the whole train stays on it.
  const top = 60 / S;
  const path = line([0, top, 0], [top, 0, 0]);
  const start = PHYS.GAP * 2; // open tracks start behind the back buffer
  const sim = new RideSim(path, ['straight'] as PieceType[], { closed: false, start, losses: { crr: 0, cda: 0 } });
  const y0 = sim.track.frame(sim.s).pos.y;
  let prevY = y0;
  let prevV = 0;
  while (true) {
    sim.step();
    const y = sim.track.frame(sim.s).pos.y;
    if (y0 - y >= 20) {
      const u = (y0 - 20 - prevY) / (y - prevY);
      near(prevV + (sim.v - prevV) * u, 19.81, 0.05, 'speed');
      break;
    }
    prevY = y;
    prevV = sim.v;
  }
});

test('crest and valley wheel loads: v=20, R=15, m=1 t', () => {
  const base = { tan: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, side: { x: 0, y: 0, z: 1 } };
  const crest = railLoads(0, 20, { ...base, curv: { x: 0, y: -1 / 15, z: 0 } });
  const valley = railLoads(0, 20, { ...base, curv: { x: 0, y: 1 / 15, z: 0 } });
  near(crest.up * PHYS.G * 1000, -16860, 15, 'crest N');
  near(valley.up * PHYS.G * 1000, 36480, 15, 'valley N');
});

test('banked turn v=15, R=25, φ=42.5° has ~0 lateral G', () => {
  const phi = (42.5 * Math.PI) / 180;
  const tan = { x: 1, y: 0, z: 0 };
  const up = { x: 0, y: Math.cos(phi), z: Math.sin(phi) }; // banked toward the centre (+z)
  const side = { x: tan.y * up.z - tan.z * up.y, y: tan.z * up.x - tan.x * up.z, z: tan.x * up.y - tan.y * up.x };
  const r = railLoads(0, 15, { tan, up, side, curv: { x: 0, y: 0, z: 1 / 25 } });
  near(r.side, 0, 0.01, 'lateral G');
});

test('ballistic release at 20 m/s, 25°: range 31.2 m, time 1.72 s', () => {
  const a = (25 * Math.PI) / 180;
  const b: Body = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 20 * Math.cos(a), y: 20 * Math.sin(a), z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 }, w: { x: 0, y: 0, z: 0 }, resting: false, splashed: false, hits: 0 };
  let t = 0;
  while (b.hits === 0 && t < 5) {
    flightStep(b, PHYS.DT, PHYS.G, () => ({ y: 0, water: false }), 0);
    t += PHYS.DT;
  }
  near(b.pos.x, 31.2, 0.2, 'range');
  near(t, 1.72, 0.02, 'time');
});

const days = [...CHALLENGES, ...Array.from({ length: 14 }, (_, i) => challengeForDay(i + 8))];

test('every legal witness ride runs clean (airtime is not derailment)', () => {
  for (const ch of days) {
    const ev = evaluate(ch, ch.witness);
    const sim = ride(ch, ev.trace.tiles, true);
    assert.equal(sim.failure, null, `${ch.id}: ${sim.failure?.kind}`);
    assert.equal(sim.phase, 'stopped');
    assert.ok(sim.airtime.some((a) => a > 0), `${ch.id} should have some airtime`);
    assert.ok(sim.minUp < 0, `${ch.id} negative G without failure`);
  }
});

const swap = (ch: Challenge, type: PieceType, to: PieceType): Route => {
  const p = ch.witness.find((q) => q.type === type)!;
  return ch.witness.map((q) => (q === p ? { ...q, type: to } : q));
};

test('too fast for a turn derails sideways and keeps its momentum', () => {
  const ch = CHALLENGES[3]!; // Bridge Festival: drop to speed 5, then brake → turn
  const r = swap(ch, 'brake', 'straight');
  const ev = evaluate(ch, r);
  assert.equal(ev.error?.code, 'turn-fast');
  const plan = crashPlan(ch, r, ev)!;
  const sim = new RideSim(new TrainPath(ch, plan.tiles), plan.tiles.map((t) => t.type), { closed: false, start: TILE * 0.78 });
  while (sim.phase === 'track') sim.step();
  assert.equal(sim.failure?.kind, 'derail-side');
  assert.ok(sim.failure!.demand > sim.failure!.rating);
  assert.equal(sim.failure!.tile, plan.tiles.length - 1, 'fails on the offending turn');
  for (const b of sim.bodies) {
    const sp = Math.hypot(b.vel.x, b.vel.y, b.vel.z) * PHYS.SCALE;
    near(sp, sim.failure!.speed, 1e-6, 'released speed');
    assert.ok(b.vel.y <= 1e-6, 'no upward velocity added on a flat turn');
  }
  while (!sim.done) sim.step();
  assert.ok(sim.bodies.every((b) => b.hits > 0), 'cars land');
});

test('too slow for the loop rolls back: a failure, not a crash', () => {
  const ch = CHALLENGES[0]!;
  const r = swap(ch, 'lift', 'loop');
  const ev = evaluate(ch, r);
  assert.equal(ev.error?.code, 'loop-slow');
  const plan = crashPlan(ch, r, ev)!;
  const sim = ride(ch, plan.tiles, plan.closed);
  assert.equal(sim.failure?.kind, 'rollback');
  assert.equal(sim.bodies.length, 0, 'no free flight on rollback');
});

test('arriving too fast hits the station buffer', () => {
  for (const ch of CHALLENGES) {
    for (const b of ch.witness.filter((p) => p.type === 'brake')) {
      const r = ch.witness.map((q) => (q === b ? { ...q, type: 'straight' as PieceType } : q));
      const ev = evaluate(ch, r);
      if (ev.error?.code !== 'approach') continue;
      const plan = crashPlan(ch, r, ev)!;
      const sim = ride(ch, plan.tiles, plan.closed);
      assert.equal(sim.failure?.kind, 'buffer', `${ch.id} brake @${b.x},${b.y}`);
    }
  }
});

test('same ride at 30, 60 and 144 FPS', () => {
  const ch = CHALLENGES[0]!;
  const tiles = evaluate(ch, ch.witness).trace.tiles;
  const runs = [30, 60, 144].map((f) => ride(ch, tiles, true, f));
  for (const r of runs) {
    assert.equal(r.t.toFixed(6), runs[0]!.t.toFixed(6));
    assert.equal(r.topSpeed, runs[0]!.topSpeed);
  }
  const crash = CHALLENGES[3]!;
  const cr = swap(crash, 'brake', 'straight');
  const plan = crashPlan(crash, cr, evaluate(crash, cr))!;
  const fails = [30, 60, 144].map((f) => ride(crash, plan.tiles, false, f));
  for (const r of fails) {
    assert.equal(r.failure?.t, fails[0]!.failure?.t);
    assert.deepEqual(r.bodies.map((b) => b.pos), fails[0]!.bodies.map((b) => b.pos));
  }
});

test('wheel ratings exceed every legal load', () => {
  for (const ch of days) {
    const sim = ride(ch, evaluate(ch, ch.witness).trace.tiles, true);
    assert.ok(sim.peakUp < PHYS.RATING_DOWN && -sim.minUp < PHYS.RATING_UP && sim.peakSide < PHYS.RATING_SIDE, ch.id);
  }
  assert.ok(W > 0);
});

test('a hazard crash test fails on the hazard tile, the hazard way', () => {
  const ch = CHALLENGES.find((c) => c.id === 'red-rock-gorge')!;
  const tiles = evaluate(ch, ch.witness).trace.tiles;
  const tile = tiles.findIndex((t) => t.x === 4 && t.y === 3);
  const sim = new RideSim(new TrainPath(ch, tiles), tiles.map((t) => t.type), { closed: true, start: TILE * 0.78, hazard: { tile, kind: 'chasm' } });
  let guard = 0;
  while (!sim.done && guard++ < 200000) sim.step();
  assert.equal(sim.failure?.kind, 'chasm');
  assert.equal(sim.failure?.tile, tile);
});

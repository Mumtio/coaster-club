// Runs a drawn track through the ride physics and scores it. The server runs
// this on every submission; its result is the official one.
import { buildDrawPath, drawChecks, drawCost, groundAt, isClosed, orbWorld, ORB_R, WORLD, type DrawPath, type DrawPoint } from './draw';
import { combineScores } from './engine';
import { RideSim, type Failure } from './physics';
import type { Challenge, Metric, Op, RiderResult, Wish } from './types';

export type DrawStats = {
  topKmh: number;
  airtime: number;
  peakG: number;
  sideG: number;
  height: number;
  trackLen: number;
  drops: number;
  views: number;
  cost: number;
};

export type DrawResult = {
  /** Closed, no crash, every orb passed: the ride can be submitted. */
  ok: boolean;
  closed: boolean;
  failure: Failure | null;
  orbs: boolean[];
  stats: DrawStats;
  riders: RiderResult[];
  /** 0..100 when ok, else 0. */
  score: number;
  minRider: number;
  /** What to tell the player when the ride is not ok. */
  message: string;
};

export const START = WORLD.TILE * 0.78;
/** Longest ride simulated (s), so a train can never run forever. */
const MAX_T = 120;

/** The tile game's wishes, read as things a real ride can be measured on. */
export function drawWish(w: Wish): Wish {
  const W = (metric: Metric, op: Op, value: number, label: string): Wish => ({ metric, op, value, points: w.points, label });
  const v = w.value;
  switch (w.metric) {
    case 'loops':
      return w.op === '==' || (w.op === '<=' && v === 0) ? W('peakG', '<=', 3, 'Gentle forces (3 G max)') : W('airtime', '>=', v >= 2 ? 0.6 : 0.3, v >= 2 ? 'Lots of airtime' : 'Some airtime');
    case 'peakSpeed':
      return w.op === '>=' ? W('topKmh', '>=', v * 15, `Top speed ${v * 15} km/h+`) : W('topKmh', '<=', v * 15 + 10, `Under ${v * 15 + 10} km/h`);
    case 'maxHeight':
      return w.op === '>=' ? W('height', '>=', v, `Reach height ${v}+`) : W('height', '<=', v + 0.5, `Stay under height ${v + 0.5}`);
    case 'drops':
      return W('drops', '>=', v, v === 1 ? 'At least 1 drop' : `At least ${v} drops`);
    case 'vistas':
      return W('views', '>=', v, v === 1 ? 'Ride past a view' : `Ride past ${v} views`);
    case 'length':
      return w.op === '>=' ? W('trackLen', '>=', v, `Track ${v}+ tiles long`) : W('trackLen', '<=', v + 2, `Track under ${v + 2} tiles`);
    case 'approachSpeed':
      return W('sideG', '<=', 1.5, 'Smooth turns');
    case 'turns':
      return w.op === '>=' ? W('sideG', '>=', 0.8, 'Swoopy turns') : W('sideG', '<=', 1.8, 'No hard turns');
    case 'brakes':
      return w.op === '>=' ? W('peakG', '<=', 3.5, 'Nothing too wild') : W('topKmh', '>=', 45, 'Keep the speed up');
    case 'lifts':
      return w.op === '>=' ? W('height', '>=', 2, 'A tall lift hill') : W('height', '<=', 2.5, 'Not too tall');
    case 'hazards':
      return W('airtime', '>=', 0.2, 'A little airtime');
    case 'cost':
      return W('cost', '<=', Math.round(v * 0.4), `Cheap: ${Math.round(v * 0.4)} coins max`);
    default:
      return w;
  }
}

const cmp = (a: number, op: Op, b: number) => (op === '>=' ? a >= b : op === '<=' ? a <= b : a === b);

export function scoreDraw(ch: Challenge, stats: DrawStats): RiderResult[] {
  return ch.riders.map((r) => {
    let score = 0;
    const wishes = r.wishes.map((raw) => {
      const w = drawWish(raw);
      const actual = (stats as Record<string, number>)[w.metric] ?? 0;
      const met = cmp(actual, w.op, w.value);
      if (met) score += w.points;
      return { wish: w, met, actual };
    });
    return { riderId: r.id, score: Math.min(100, score), wishes };
  });
}

/** Drops of 0.75 levels or more, peak to the next valley. */
function countDrops(path: DrawPath): number {
  let drops = 0;
  let hi = path.cells[0]?.h ?? 0;
  let lo = hi;
  for (const c of path.cells) {
    if (c.h > hi) {
      if (hi - lo >= 0.75) drops++;
      hi = c.h;
      lo = c.h;
    } else if (c.h < lo) lo = c.h;
    if (hi - lo >= 0.75 && c.h > lo + 0.3) {
      drops++;
      hi = c.h;
      lo = c.h;
    }
  }
  if (hi - lo >= 0.75) drops++;
  return drops;
}

function countViews(ch: Challenge, path: DrawPath): number {
  let n = 0;
  for (const v of ch.vistas) if (path.cells.some((c) => Math.hypot(c.x - v.x, c.z - v.y) <= 1.05)) n++;
  return n;
}

export function measure(ch: Challenge, path: DrawPath, sim: RideSim): DrawStats {
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return {
    topKmh: Math.round(sim.topSpeed * 3.6),
    airtime: r1(Math.max(0, ...sim.airtime)),
    peakG: r1(sim.peakUp),
    sideG: r1(sim.peakSide),
    height: r1(Math.max(0, ...path.cells.map((c) => c.h))),
    trackLen: Math.round(path.length / WORLD.TILE),
    drops: countDrops(path),
    views: countViews(ch, path),
    cost: drawCost(path),
  };
}

/** Everything the renderer and the simulation share for one drawn track. */
export function rideSetup(ch: Challenge, pts: DrawPoint[]) {
  const path = buildDrawPath(ch, pts);
  const opts = {
    closed: true,
    start: START,
    end: path.length + START,
    ground: (x: number, z: number) => groundAt(ch, x, z),
    checks: drawChecks(ch, path),
    orbs: (ch.orbs ?? []).map((o) => orbWorld(ch, o)),
    orbR: ORB_R,
  };
  return { path, opts };
}

export function simulateDraw(ch: Challenge, pts: DrawPoint[]): DrawResult {
  const closed = isClosed(ch, pts);
  const { path, opts } = rideSetup(ch, pts);
  const sim = new RideSim(path, path.types, opts);
  if (closed) {
    let guard = 0;
    while (!sim.done && sim.t < MAX_T && guard++ < MAX_T * 130) sim.step();
  }
  const stats = measure(ch, path, sim);
  const riders = scoreDraw(ch, stats);
  const orbs = sim.orbHit.slice();
  const missed = orbs.filter((o) => !o).length;
  const failure = closed ? sim.failure : null;
  const ok = closed && !failure && missed === 0 && sim.done;
  const scores = riders.map((r) => r.score);
  const message = !closed
    ? 'Close the circuit: bring the track back into the station.'
    : failure
      ? failure.cause
      : missed
        ? `Missed ${missed} checkpoint${missed === 1 ? '' : 's'}. Route the track through every glowing orb.`
        : sim.done
          ? ''
          : 'The ride never finished.';
  return { ok, closed, failure, orbs, stats, riders, score: ok ? combineScores(scores) : 0, minRider: ok ? Math.min(...scores) : 0, message };
}

// Ride physics, after the Coaster Club Physics Handbook.
//
// The train is a point mass on a 1-D track (arc length s) with a shared speed v,
// integrated with a fixed 1/120 s semi-implicit Euler step, so the same route
// gives the same ride at any frame rate. Rail reactions and rider G come from
// a = a_t·T + v²·κ. When a wheel load exceeds its rating the cars leave the
// rails and fly ballistically, keeping the momentum they had.
//
// This is presentation only. Puzzle scoring stays on the integer rules in
// src/shared/core so the daily leaderboard is identical on every device.
import type { Challenge, Evaluation, PieceType, Route, TileTrace } from './types';
import { exitDir } from './pieces';

export type Vec = { x: number; y: number; z: number };

/** The parts of TrainPath the simulation needs (world units). */
export interface PathLike {
  pts: Vec[];
  ups: Vec[];
  cum: number[];
  tileAtSample: number[];
  tileStart: number[];
  length: number;
}

export const PHYS = {
  /** Metres per world unit: a tile is 16 m, one height level 8.4 m. */
  SCALE: 8,
  G: 9.81,
  DT: 1 / 120,
  CAR_MASS: 800,
  CARS: 3,
  /** World-unit spacing between car centres (matches Train). */
  GAP: 0.78,
  CRR: 0.001,
  RHO: 1.2,
  CDA: 0.4,
  /** Chain / lift and brake target speed — the rules' "speed 2". */
  V_LIFT: 10,
  V_BRAKE: 10,
  LAUNCH_ACC: 1.5,
  LIFT_PUSH: 0.5,
  LIFT_TRIM: 0.8,
  BRAKE_MAX: 1.2,
  STATION_BRAKE: 0.63,
  BUFFER_V: 2,
  /** Exit trim on every loop: the rules' "loop costs 1 speed", as v² removed. */
  LOOP_TRIM_V2: 50,
  /** Entry trim caps v² going into a loop, keeping the crown and sides sane. */
  LOOP_MAX_V2: 270,
  /** Wheel ratings per car, in multiples of the car's weight. */
  RATING_DOWN: 7,
  RATING_UP: 4,
  RATING_SIDE: 4.5,
} as const;

export type Losses = { crr: number; cda: number };

// ---------- small vector helpers ----------
const v3 = (x = 0, y = 0, z = 0): Vec => ({ x, y, z });
const sub = (a: Vec, b: Vec): Vec => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const add = (a: Vec, b: Vec): Vec => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const mul = (a: Vec, k: number): Vec => v3(a.x * k, a.y * k, a.z * k);
const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec, b: Vec): Vec => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const len = (a: Vec) => Math.hypot(a.x, a.y, a.z);
const norm = (a: Vec): Vec => {
  const l = len(a) || 1;
  return v3(a.x / l, a.y / l, a.z / l);
};
const lerp = (a: Vec, b: Vec, u: number): Vec => v3(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u);

export type Frame = { pos: Vec; tan: Vec; up: Vec; side: Vec; curv: Vec };

/** Rail force per unit mass and rider G in the car frame (handbook §3–4). */
export function railLoads(at: number, v: number, f: Pick<Frame, 'tan' | 'up' | 'side' | 'curv'>, g = PHYS.G) {
  const a = add(mul(f.tan, at), mul(f.curv, v * v));
  const r = v3(a.x, a.y + g, a.z); // a − g, with g = (0, −g, 0)
  return { up: dot(r, f.up) / g, side: dot(r, f.side) / g, fwd: dot(r, f.tan) / g, accel: a };
}

// ---------- track profile in metres ----------
export class Track {
  readonly n: number;
  readonly s: Float64Array;
  readonly length: number;
  readonly tileStart: number[];
  private P: Vec[] = [];
  private T: Vec[] = [];
  private U: Vec[] = [];
  private K: Vec[] = [];
  private tile: number[];

  constructor(path: PathLike, private types: PieceType[], readonly closed: boolean) {
    const S = PHYS.SCALE;
    this.n = path.pts.length;
    this.s = Float64Array.from(path.cum, (c) => c * S);
    this.length = path.length * S;
    this.tileStart = path.tileStart.map((c) => c * S);
    this.tile = path.tileAtSample.slice();
    this.P = path.pts.map((p) => mul(p, S));
    const n = this.n;
    // Segment tangents, then sample tangents and curvature vectors (dT/ds).
    const seg: Vec[] = [];
    const segLen: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const d = sub(this.P[i + 1]!, this.P[i]!);
      segLen.push(len(d) || 1e-6);
      seg.push(norm(d));
    }
    for (let i = 0; i < n; i++) {
      let a = i - 1;
      let b = i;
      if (a < 0) a = closed ? n - 2 : 0;
      if (b > n - 2) b = closed ? 0 : n - 2;
      const ta = seg[a]!;
      const tb = seg[b]!;
      this.T.push(norm(add(ta, tb)));
      const ds = (segLen[a]! + segLen[b]!) / 2;
      this.K.push(a === b ? v3() : mul(sub(tb, ta), 1 / ds));
      const up = path.ups[i]!;
      const t = this.T[i]!;
      const u = norm(sub(up, mul(t, dot(up, t))));
      this.U.push(u);
      // The loop's small sideways offset only keeps its rails apart on screen;
      // physics treats the loop as planar, so drop that lateral curvature.
      if (types[this.tile[i]!] === 'loop') {
        const b = cross(t, u);
        this.K[i] = sub(this.K[i]!, mul(b, dot(this.K[i]!, b)));
      }
    }
  }

  wrap(s: number) {
    if (this.closed) {
      const L = this.length || 1;
      return ((s % L) + L) % L;
    }
    return Math.min(Math.max(s, 0), this.length);
  }

  private find(s: number) {
    const d = this.wrap(s);
    let lo = 0;
    let hi = this.n - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.s[mid]! <= d) lo = mid;
      else hi = mid;
    }
    const a = this.s[lo]!;
    const b = this.s[hi]!;
    return { lo, hi, u: b > a ? Math.min(1, Math.max(0, (d - a) / (b - a))) : 0 };
  }

  frame(s: number): Frame {
    const { lo, hi, u } = this.find(s);
    const tan = norm(lerp(this.T[lo]!, this.T[hi]!, u));
    const upRaw = lerp(this.U[lo]!, this.U[hi]!, u);
    const up = norm(sub(upRaw, mul(tan, dot(upRaw, tan))));
    return { pos: lerp(this.P[lo]!, this.P[hi]!, u), tan, up, side: cross(tan, up), curv: lerp(this.K[lo]!, this.K[hi]!, u) };
  }

  tileAt(s: number): number {
    const d = this.wrap(s);
    let idx = 0;
    for (let i = 0; i < this.tileStart.length; i++) if (this.tileStart[i]! <= d) idx = i;
    return idx;
  }

  typeAt(s: number): PieceType {
    return this.types[this.tileAt(s)] ?? 'straight';
  }

  /** 0..1 progress through the tile at s. */
  tileProgress(s: number): { tile: number; u: number; len: number } {
    const d = this.wrap(s);
    const tile = this.tileAt(s);
    const a = this.tileStart[tile]!;
    const b = this.tileStart[tile + 1] ?? this.length;
    return { tile, u: b > a ? (d - a) / (b - a) : 0, len: b - a };
  }
}

// ---------- free flight ----------
export type Quat = { x: number; y: number; z: number; w: number };
export type Body = { pos: Vec; vel: Vec; q: Quat; w: Vec; resting: boolean; splashed: boolean; hits: number };

export function quatFromBasis(side: Vec, up: Vec, back: Vec): Quat {
  // Columns: side, up, back (same basis Train.place uses).
  const m00 = side.x, m01 = up.x, m02 = back.x;
  const m10 = side.y, m11 = up.y, m12 = back.y;
  const m20 = side.z, m21 = up.z, m22 = back.z;
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    return { w: 0.25 / s, x: (m21 - m12) * s, y: (m02 - m20) * s, z: (m10 - m01) * s };
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return { w: (m21 - m12) / s, x: 0.25 * s, y: (m01 + m10) / s, z: (m02 + m20) / s };
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return { w: (m02 - m20) / s, x: (m01 + m10) / s, y: 0.25 * s, z: (m12 + m21) / s };
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return { w: (m10 - m01) / s, x: (m02 + m20) / s, y: (m12 + m21) / s, z: 0.25 * s };
}

function integrateQuat(q: Quat, w: Vec, dt: number): Quat {
  const hx = w.x * dt * 0.5, hy = w.y * dt * 0.5, hz = w.z * dt * 0.5;
  const r = {
    x: q.x + hx * q.w + hy * q.z - hz * q.y,
    y: q.y + hy * q.w + hz * q.x - hx * q.z,
    z: q.z + hz * q.w + hx * q.y - hy * q.x,
    w: q.w - hx * q.x - hy * q.y - hz * q.z,
  };
  const l = Math.hypot(r.x, r.y, r.z, r.w) || 1;
  return { x: r.x / l, y: r.y / l, z: r.z / l, w: r.w / l };
}

/**
 * One ballistic step: p(τ) = p₀ + u₀τ + ½gτ² via semi-implicit Euler, then a
 * simple ground contact. Units are whatever `g` and `ground` use.
 */
export function flightStep(b: Body, dt: number, g: number, ground: (x: number, z: number) => { y: number; water: boolean }, halfHeight: number) {
  if (b.resting) return null;
  b.vel.y -= g * dt;
  b.pos = add(b.pos, mul(b.vel, dt));
  b.q = integrateQuat(b.q, b.w, dt);
  const gr = ground(b.pos.x, b.pos.z);
  const floor = gr.y + halfHeight;
  if (b.pos.y > floor) return null;
  b.pos.y = floor;
  const impact = -b.vel.y;
  if (gr.water) {
    b.splashed = true;
    b.vel = mul(b.vel, 0.55);
    b.vel.y = 0;
    b.pos.y = floor - halfHeight * 0.8;
    b.w = mul(b.w, 0.6);
  } else {
    b.vel.y = impact * 0.28;
    b.vel.x *= 0.62;
    b.vel.z *= 0.62;
    b.w = mul(b.w, 0.62);
  }
  b.hits++;
  if (len(b.vel) < 0.08 * Math.sqrt(g) || b.hits > 8) {
    b.resting = true;
    b.vel = v3();
    b.w = v3();
  }
  return impact > 0.3 * Math.sqrt(g) ? (gr.water ? 'splash' : 'impact') : null;
}

// ---------- the ride ----------
export type FailureKind = 'derail-side' | 'derail-up' | 'derail-down' | 'buffer' | 'rollback' | 'rockfall' | 'gust' | 'worn' | 'chasm' | 'crash';
export type HazardFail = 'rockfall' | 'gust' | 'worn' | 'chasm';

export type Failure = {
  kind: FailureKind;
  t: number;
  tile: number;
  car: number;
  /** Speed when it happened, m/s. */
  speed: number;
  /** Load the part saw and what it is rated for, kN (0 when not a load failure). */
  demand: number;
  rating: number;
  component: string;
  cause: string;
};

export type RiderG = { up: number; side: number; fwd: number };

export type RideEvent = { type: 'derail' | 'impact' | 'splash' | 'buffer' | 'rollback' | 'orb'; car?: number; orb?: number };

/**
 * A rule checked when the lead car reaches arc length `s` (world units):
 * a hazard with a speed window, or an obstacle the track runs into.
 */
export type RideCheck = { s: number; kind: HazardFail | 'crash'; minV?: number; maxV?: number; name?: string };

export type SimOptions = {
  closed: boolean;
  /** Lead-car start, world units. */
  start: number;
  /** Where the closed ride stops, world units (lap + start). */
  end?: number;
  losses?: Losses;
  ground?: (x: number, z: number) => { y: number; water: boolean };
  /** Crash test for a hazard rule: fail on this tile in this way. */
  hazard?: { tile: number; kind: HazardFail };
  /** Drawn tracks: rules checked as the lead car passes them, sorted by s. */
  checks?: RideCheck[];
  /** Drawn tracks: checkpoint orbs (world units) the lead car must pass. */
  orbs?: Vec[];
  /** Orb radius, world units. */
  orbR?: number;
};

export class RideSim {
  private hazard: { tile: number; kind: HazardFail } | null = null;
  readonly track: Track;
  t = 0;
  /** Lead car arc length, metres (not wrapped). */
  s: number;
  v = 0;
  at = 0;
  phase: 'track' | 'flight' | 'stopped' = 'track';
  failure: Failure | null = null;
  events: RideEvent[] = [];
  g: RiderG[] = [];
  peakUp = 1;
  minUp = 1;
  peakSide = 0;
  topSpeed = 0;
  airtime: number[] = [];
  bodies: Body[] = [];
  /** Which checkpoint orbs the lead car has passed. */
  orbHit: boolean[] = [];
  private checks: RideCheck[] = [];
  private nextCheck = 0;
  private orbs: Vec[] = [];
  private orbR = 0.9;
  private acc = 0;
  private endS: number;
  stationEntryV = -1;
  private stationEntryD = 0;
  private settle = 0;
  private losses: Losses;
  private ground: (x: number, z: number) => { y: number; water: boolean };

  constructor(path: PathLike, types: PieceType[], opts: SimOptions) {
    this.track = new Track(path, types, opts.closed);
    this.s = opts.start * PHYS.SCALE;
    this.endS = (opts.end ?? path.length + opts.start) * PHYS.SCALE;
    this.losses = opts.losses ?? { crr: PHYS.CRR, cda: PHYS.CDA };
    this.ground = opts.ground ?? (() => ({ y: 0, water: false }));
    this.hazard = opts.hazard ?? null;
    this.checks = (opts.checks ?? []).map((c) => ({ ...c, s: c.s * PHYS.SCALE }));
    this.orbs = (opts.orbs ?? []).map((o) => mul(o, PHYS.SCALE));
    this.orbR = (opts.orbR ?? 0.9) * PHYS.SCALE;
    this.orbHit = this.orbs.map(() => false);
    for (let i = 0; i < PHYS.CARS; i++) {
      this.g.push({ up: 1, side: 0, fwd: 0 });
      this.airtime.push(0);
    }
  }

  get done() {
    return this.phase === 'stopped';
  }

  /** Lead car position in world units, for the renderer. */
  get sWorld() {
    return this.s / PHYS.SCALE;
  }

  carS(i: number) {
    return this.s - i * PHYS.GAP * PHYS.SCALE;
  }

  /** Advance by a frame of real time using fixed steps. Returns events raised. */
  advance(dt: number): RideEvent[] {
    this.events = [];
    this.acc += Math.min(dt, 0.25);
    while (this.acc >= PHYS.DT - 1e-12 && this.phase !== 'stopped') {
      this.acc -= PHYS.DT;
      this.step();
    }
    return this.events;
  }

  step() {
    const dt = PHYS.DT;
    this.t += dt;
    if (this.phase === 'flight') return this.stepFlight(dt);
    if (this.phase === 'stopped') return;
    this.stepTrack(dt);
  }

  private stepTrack(dt: number) {
    const { G, CARS, CAR_MASS } = PHYS;
    const tr = this.track;
    const M = CAR_MASS * CARS;
    const frames: Frame[] = [];
    for (let i = 0; i < CARS; i++) frames.push(tr.frame(this.carS(i)));

    // Gravity along the track, shared by the coupled cars.
    let aGrav = 0;
    for (const f of frames) aGrav += -G * f.tan.y;
    aGrav /= CARS;

    // Ride controls: launch tyres, lift motor, brakes.
    let aCtrl = 0;
    let onLift = false;
    const lap = tr.closed && this.s >= tr.length;
    if (!lap && tr.tileAt(this.s) === 0 && this.s < tr.tileStart[1]!) {
      if (this.v < PHYS.V_LIFT) aCtrl += Math.min(PHYS.LAUNCH_ACC * G, 6 * (PHYS.V_LIFT - this.v));
    }
    for (let i = 0; i < CARS; i++) {
      const type = tr.typeAt(this.carS(i));
      const f = frames[i]!;
      if (type === 'lift') {
        onLift = true;
        aCtrl += (G * f.tan.y + Math.max(-PHYS.LIFT_TRIM * G, Math.min(PHYS.LIFT_PUSH * G, 4 * (PHYS.V_LIFT - this.v)))) / CARS;
      } else if (type === 'loop' && this.v > 0) {
        const p = tr.tileProgress(this.carS(i));
        if (p.u > 0.8) aCtrl -= PHYS.LOOP_TRIM_V2 / (2 * 0.2 * p.len) / CARS;
        if (i === 0 && p.u < 0.06 && this.v * this.v > PHYS.LOOP_MAX_V2) aCtrl -= Math.min(PHYS.BRAKE_MAX * 2 * G, 8 * (this.v - Math.sqrt(PHYS.LOOP_MAX_V2)));
      } else if (type === 'brake' && this.v > PHYS.V_BRAKE) {
        aCtrl -= Math.min(PHYS.BRAKE_MAX * G, 3 * (this.v - PHYS.V_BRAKE)) / CARS;
      }
    }

    // Losses use the wheel loads from the previous step.
    let nAbs = 0;
    for (const g of this.g) nAbs += Math.abs(g.up) + Math.abs(g.side);
    nAbs = (nAbs / CARS) * G;
    const sgn = Math.sign(this.v);
    const aLoss = -sgn * (this.losses.crr * nAbs + (0.5 * PHYS.RHO * this.losses.cda * this.v * this.v) / M);

    // Station brakes on the way home.
    let aStation = 0;
    if (lap) {
      const d = this.endS - this.s;
      if (this.stationEntryV < 0) {
        this.stationEntryV = this.v;
        this.stationEntryD = d;
      }
      if (this.v > 0) aStation = -Math.min(PHYS.STATION_BRAKE * G, (this.v * this.v) / (2 * Math.max(d, 0.05)));
    }

    this.at = aGrav + aCtrl + aLoss + aStation;
    const vPrev = this.v;
    this.v += this.at * dt;
    if (aStation && vPrev > 0 && this.v < 0) this.v = 0;
    if (onLift && this.v < 0) this.v = 0; // anti-rollback dogs
    if (lap && this.v < 0.6 && this.endS - this.s > 0.02) this.v = 0.6; // station tyres creep to the mark
    this.s += this.v * dt;
    this.topSpeed = Math.max(this.topSpeed, Math.abs(this.v));

    // Open (crash-test) tracks end at the station's back buffer.
    if (!tr.closed && this.s < PHYS.GAP * 2 * PHYS.SCALE) {
      this.s = PHYS.GAP * 2 * PHYS.SCALE;
      this.v = 0;
    }

    // Hazard crash test: the lead car reaches the middle of the hazard tile.
    if (this.hazard && !this.failure) {
      const hz = this.hazard;
      const p = tr.tileProgress(this.carS(0));
      if (p.tile === hz.tile && p.u >= (hz.kind === 'chasm' ? 0.35 : 0.5)) return this.hazardFail(hz.kind);
    }

    // Drawn tracks: checkpoint orbs and per-place rules at the lead car.
    if (!this.failure && (this.orbs.length || this.checks.length)) {
      const lead = this.carS(0);
      if (this.orbs.length) {
        const p = tr.frame(lead).pos;
        this.orbs.forEach((o, k) => {
          if (!this.orbHit[k] && len(sub(o, p)) <= this.orbR) {
            this.orbHit[k] = true;
            this.events.push({ type: 'orb', orb: k });
          }
        });
      }
      while (this.nextCheck < this.checks.length && this.checks[this.nextCheck]!.s <= lead && lead < tr.length) {
        const c = this.checks[this.nextCheck++]!;
        const v = Math.abs(this.v);
        const bad = (c.minV !== undefined && v < c.minV) || (c.maxV !== undefined && v > c.maxV) || (c.minV === undefined && c.maxV === undefined);
        if (!bad) continue;
        if (c.kind === 'crash') return this.obstacleCrash(c.name ?? 'an obstacle');
        return this.hazardFail(c.kind);
      }
    }

    // Rider G and wheel checks.
    for (let i = 0; i < CARS; i++) {
      const f = tr.frame(this.carS(i));
      const r = railLoads(this.at, this.v, f);
      this.g[i] = { up: r.up, side: r.side, fwd: r.fwd };
      if (r.up < 0) this.airtime[i]! += dt;
      this.peakUp = Math.max(this.peakUp, r.up);
      this.minUp = Math.min(this.minUp, r.up);
      this.peakSide = Math.max(this.peakSide, Math.abs(r.side));
      if (!this.failure) {
        const W = (CAR_MASS * G) / 1000;
        if (Math.abs(r.side) > PHYS.RATING_SIDE) return this.derail('derail-side', i, Math.abs(r.side) * W, PHYS.RATING_SIDE * W);
        if (r.up < -PHYS.RATING_UP) return this.derail('derail-up', i, -r.up * W, PHYS.RATING_UP * W);
        if (r.up > PHYS.RATING_DOWN) return this.derail('derail-down', i, r.up * W, PHYS.RATING_DOWN * W);
      }
    }

    // Rollback: the train stops climbing and runs backwards. Not a crash.
    if (!this.failure && vPrev >= 0 && this.v < 0) {
      this.failure = {
        kind: 'rollback',
        t: this.t,
        tile: tr.tileAt(this.s),
        car: 0,
        speed: 0,
        demand: 0,
        rating: 0,
        component: 'Train energy',
        cause: 'The train ran out of speed on the climb and rolled back. Nothing broke — it just could not make it over.',
      };
      this.events.push({ type: 'rollback' });
    }

    if (lap && this.s >= this.endS - 0.02) {
      if (this.v > PHYS.BUFFER_V && !this.failure) {
        const need = (M * this.stationEntryV * this.stationEntryV) / (2 * Math.max(this.stationEntryD, 0.05)) / 1000;
        this.failure = {
          kind: 'buffer',
          t: this.t,
          tile: 0,
          car: 0,
          speed: this.v,
          demand: need,
          rating: (M * PHYS.STATION_BRAKE * G) / 1000,
          component: 'Station brakes',
          cause: 'The train came home too fast for the station brakes and struck the end buffer.',
        };
        this.events.push({ type: 'buffer' });
      }
      this.s = this.endS;
      this.v = 0;
      this.phase = 'stopped';
      return;
    }
    if (this.failure?.kind === 'rollback') {
      this.settle = Math.abs(this.v) < 0.4 ? this.settle + dt : 0;
      if (this.settle > 0.6 || this.t - this.failure.t > 7) this.phase = 'stopped';
    }
  }

  private derail(kind: FailureKind, car: number, demand: number, rating: number) {
    const tr = this.track;
    const where = kind === 'derail-side' ? 'side (guide) wheels' : kind === 'derail-up' ? 'upstop wheels' : 'road wheels';
    const cause =
      kind === 'derail-side'
        ? 'Taken too fast, the curve pushed the cars sideways harder than the guide wheels can hold. The train left the rails with the momentum it had.'
        : kind === 'derail-up'
          ? 'The crest threw the cars upward harder than the upstop wheels can hold.'
          : 'The dip pressed the cars into the rails harder than the road wheels can take.';
    this.failure = { kind, t: this.t, tile: tr.tileAt(this.carS(car)), car, speed: Math.abs(this.v), demand, rating, component: `Car ${car + 1} ${where}`, cause };
    this.events.push({ type: 'derail', car });
    // Release every car with the velocity it had on the rails. No extra lift.
    const S = PHYS.SCALE;
    this.bodies = [];
    for (let i = 0; i < PHYS.CARS; i++) {
      const f = tr.frame(this.carS(i));
      const vel = mul(f.tan, this.v / S);
      const back = mul(f.tan, -1);
      // Tumble about the travel direction, away from the side load.
      const spin = (this.g[i]!.side >= 0 ? 1 : -1) * (1.2 + 0.25 * i);
      const w = add(mul(f.tan, spin), mul(f.up, 0.35 * (i - 1)));
      this.bodies.push({ pos: add(mul(f.pos, 1 / S), mul(f.up, 0.06)), vel, q: quatFromBasis(f.side, f.up, back), w, resting: false, splashed: false, hits: 0 });
    }
    this.phase = 'flight';
  }

  /** The track runs into something solid: the train stops dead and is thrown. */
  private obstacleCrash(name: string) {
    this.derail('derail-side', 0, 0, 0);
    this.events.pop();
    const f = this.failure!;
    f.kind = 'crash';
    f.component = name;
    f.cause = `The track runs into ${name}. Raise it or go around.`;
    this.bodies.forEach((b, i) => {
      b.vel = add(mul(b.vel, 0.25), v3(0, 0.15 * (3 - i), 0));
    });
    this.events.push({ type: 'impact', car: 0 });
  }

  /** Act out a hazard rule: the cause is the hazard, not an overloaded wheel. */
  private hazardFail(kind: HazardFail) {
    const TEXT: Record<HazardFail, [string, string]> = {
      rockfall: ['Falling rocks', 'The train crawled under the rockfall too slowly and a boulder struck the lead car. Dash through at speed 3 or more.'],
      gust: ['Side wind', 'Raised track caught the gust. The wind pushed the cars off the rails. Keep this cell at ground level.'],
      worn: ['Worn rail', 'The worn rail could not take the speed and snapped under the train. Brake to speed 2 or less first.'],
      chasm: ['Gorge', 'There was nothing under the track. The train fell into the gorge. Raise the track to level 1 or more.'],
    };
    const [component, cause] = TEXT[kind];
    this.derail('derail-side', 0, 0, 0);
    this.events.pop(); // replaced by the hazard's own impact event below
    const f = this.failure!;
    f.kind = kind;
    f.component = component;
    f.cause = cause;
    // Give each hazard its own way of throwing the cars.
    const S = PHYS.SCALE;
    const fr = this.track.frame(this.carS(0));
    this.bodies.forEach((b, i) => {
      const k = 1 - i * 0.25;
      if (kind === 'gust') b.vel = add(b.vel, add(mul(fr.side, 2.2 * k), mul(fr.up, 0.6 * k)));
      else if (kind === 'rockfall') b.vel = add(mul(b.vel, 0.4), add(mul(fr.side, 1.2 * k), mul(fr.up, -0.8)));
      else if (kind === 'worn') b.vel = add(mul(b.vel, 0.7), mul(fr.up, -0.4 * k));
      else b.vel = add(mul(b.vel, 0.6), mul(fr.up, -0.2));
      void S;
    });
    this.events.push({ type: 'impact', car: 0 });
  }

  private stepFlight(dt: number) {
    const gW = PHYS.G / PHYS.SCALE;
    let all = true;
    this.bodies.forEach((b, i) => {
      const ev = flightStep(b, dt, gW, this.ground, 0.12);
      if (ev) this.events.push({ type: ev, car: i });
      if (!b.resting) all = false;
    });
    if (all || (this.failure && this.t - this.failure.t > 6)) this.phase = 'stopped';
  }
}

// ---------- crash tests ----------
/** Rule errors the physics can act out instead of just naming. */
export const PHYSICAL_ERRORS = new Set(['turn-fast', 'loop-slow', 'approach', 'rockfall', 'gust', 'worn', 'chasm']);
export const HAZARD_ERRORS = new Set<string>(['rockfall', 'gust', 'worn', 'chasm']);

/**
 * The tiles a crash-test ride runs on for a physical rule error: the traced
 * chain plus the offending piece. `closed` is true when the whole lap rides.
 */
export type CrashPlan = { tiles: TileTrace[]; closed: boolean; hazard?: { tile: number; kind: HazardFail } | undefined };
export function crashPlan(ch: Challenge, route: Route, ev: Evaluation): CrashPlan | null {
  const e = ev.error;
  if (!e || !PHYSICAL_ERRORS.has(e.code)) return null;
  const tiles = ev.trace.tiles.slice();
  if (e.code === 'approach') return ev.trace.closed ? { tiles, closed: true } : null;
  const last = tiles[tiles.length - 1];
  const p = route.find((q) => q.x === e.x && q.y === e.y);
  if (!last || !p) return null;
  const out = exitDir(p.type, p.rot, last.outDir);
  if (out === null) return null;
  const hOut = Math.max(0, last.hOut + (p.type === 'lift' ? 1 : p.type === 'drop' ? -1 : 0));
  tiles.push({ x: p.x, y: p.y, type: p.type, rot: p.rot, inDir: last.outDir, outDir: out, hIn: last.hOut, hOut, speedIn: last.speedOut, speedOut: last.speedOut });
  void ch;
  return { tiles, closed: false, hazard: HAZARD_ERRORS.has(e.code) ? { tile: tiles.length - 1, kind: e.code as HazardFail } : undefined };
}

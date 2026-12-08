// Drawn tracks: freehand control points → a smooth, banked circuit the ride
// physics can run. Pure and deterministic, shared by client and server.
import { cellKind } from './engine';
import type { PathLike, RideCheck, Vec } from './physics';
import type { Challenge, Orb, PieceType } from './types';

/** World units, matching the renderer (track.ts). */
export const WORLD = { TILE: 2, BASE: 0.34, LEVEL: 1.05, HILL: 0.62 } as const;
export const MAX_H = 4;
export const MAX_POINTS = 80;
/** The drawing closes when it ends this close to the station entry (tiles). */
export const CLOSE_R = 0.6;
/** An orb is passed when the lead car comes this close (world units). */
export const ORB_R = 0.9;

/** A control point: x, z in cell units (cell centres are integers), h in levels. */
export type DrawPoint = { x: number; z: number; h: number };

export type DrawPath = PathLike & {
  types: PieceType[];
  /** Per sample: cell-unit position and height in levels. */
  cells: { x: number; z: number; h: number }[];
  closed: boolean;
};

const q4 = (v: number) => Math.round(v * 4) / 4;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function clampPoint(ch: Challenge, p: DrawPoint): DrawPoint {
  const { width: W, height: H } = ch.terrain;
  return { x: clamp(q4(p.x), -0.5, W - 0.5), z: clamp(q4(p.z), -0.5, H - 0.5), h: clamp(q4(p.h), 0, MAX_H) };
}

// ---------- codec: 3 base64url chars per point (x·4+2, z·4+2, h·4) ----------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function encodeDraw(pts: DrawPoint[]): string {
  return pts
    .slice(0, MAX_POINTS)
    .map((p) => B64[clamp(Math.round(p.x * 4) + 2, 0, 63)]! + B64[clamp(Math.round(p.z * 4) + 2, 0, 63)]! + B64[clamp(Math.round(p.h * 4), 0, 63)]!)
    .join('');
}

export function decodeDraw(s: unknown): DrawPoint[] | null {
  if (typeof s !== 'string' || s.length === 0 || s.length % 3 !== 0 || s.length > MAX_POINTS * 3) return null;
  const out: DrawPoint[] = [];
  for (let i = 0; i < s.length; i += 3) {
    const a = B64.indexOf(s[i]!);
    const b = B64.indexOf(s[i + 1]!);
    const c = B64.indexOf(s[i + 2]!);
    if (a < 0 || b < 0 || c < 0 || c > MAX_H * 4) return null;
    out.push({ x: (a - 2) / 4, z: (b - 2) / 4, h: c / 4 });
  }
  return out;
}

// ---------- geometry ----------
export const stationExit = (ch: Challenge): DrawPoint => ({ x: ch.station.x + 0.5, z: ch.station.y, h: 0 });
export const stationEntry = (ch: Challenge): DrawPoint => ({ x: ch.station.x - 0.5, z: ch.station.y, h: 0 });

const dist2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** The circuit is closed when the last point reaches the station entry. */
export function isClosed(ch: Challenge, pts: DrawPoint[]): boolean {
  const last = pts[pts.length - 1];
  return pts.length >= 2 && !!last && dist2(last, stationEntry(ch)) <= CLOSE_R && last.h <= 0.5;
}

export function toWorld(ch: Challenge, p: DrawPoint): Vec {
  const { width: W, height: H } = ch.terrain;
  return { x: (p.x - (W - 1) / 2) * WORLD.TILE, y: WORLD.BASE + WORLD.LEVEL * p.h, z: (p.z - (H - 1) / 2) * WORLD.TILE };
}

export function orbWorld(ch: Challenge, o: Orb): Vec {
  return toWorld(ch, { x: o.x, z: o.z, h: o.h });
}

/** Ground height and water under a world position. */
export function groundAt(ch: Challenge, x: number, z: number): { y: number; water: boolean } {
  const gx = Math.round(x / WORLD.TILE + (ch.terrain.width - 1) / 2);
  const gy = Math.round(z / WORLD.TILE + (ch.terrain.height - 1) / 2);
  const k = cellKind(ch, gx, gy);
  if (k === 'hill') return { y: WORLD.HILL, water: false };
  if (k === 'chasm') return { y: -3.3, water: false };
  if (k === 'water') return { y: -0.12, water: true };
  return { y: 0, water: false };
}

/** The user's points, cleaned: in the park, outside the station, spaced out. */
export function controlPoints(ch: Challenge, pts: DrawPoint[]): DrawPoint[] {
  const s = { x: ch.station.x, z: ch.station.y };
  const out: DrawPoint[] = [];
  const leadOut = { x: s.x + 1, z: s.z };
  const leadIn = { x: s.x - 1, z: s.z };
  for (const raw of pts.slice(0, MAX_POINTS)) {
    const p = clampPoint(ch, raw);
    if (Math.abs(p.x - s.x) < 0.6 && Math.abs(p.z - s.z) < 0.6) continue;
    if (dist2(p, leadIn) < 0.45 || dist2(p, stationEntry(ch)) < 0.45) continue;
    if (out.length === 0 && dist2(p, leadOut) < 0.35) continue;
    const prev = out[out.length - 1];
    if (prev && dist2(prev, p) < 0.3 && Math.abs(prev.h - p.h) < 0.3) continue;
    out.push(p);
  }
  return out;
}

/** Centripetal Catmull-Rom point between p1 and p2. */
function catmull(p0: Vec, p1: Vec, p2: Vec, p3: Vec, u: number): Vec {
  const kn = (a: Vec, b: Vec) => Math.max(1e-4, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)));
  const t0 = 0;
  const t1 = t0 + kn(p0, p1);
  const t2 = t1 + kn(p1, p2);
  const t3 = t2 + kn(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const L = (a: Vec, b: Vec, ta: number, tb: number): Vec => {
    const w = (t - ta) / (tb - ta);
    return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w, z: a.z + (b.z - a.z) * w };
  };
  const A1 = L(p0, p1, t0, t1);
  const A2 = L(p1, p2, t1, t2);
  const A3 = L(p2, p3, t2, t3);
  const B1 = L(A1, A2, t0, t2);
  const B2 = L(A2, A3, t1, t3);
  return L(B1, B2, t1, t2);
}

/** Banking: each curve leans for the speed the train should have there. */
const BANK_MAX = 1.3;
const BANK_VMIN = 6;

/**
 * The full circuit: station (entry → exit), then the drawn spline back to the
 * entry. Segment types: station, the first climb as a chain lift, the rest
 * plain track, and a brake run just before the station.
 */
export function buildDrawPath(ch: Challenge, pts: DrawPoint[]): DrawPath {
  const { TILE } = WORLD;
  const sx = ch.station.x;
  const sz = ch.station.y;
  const W = (x: number, z: number, h = 0) => toWorld(ch, { x, z, h });
  const user = controlPoints(ch, pts);
  const ctrl: Vec[] = [W(sx + 0.5, sz), W(sx + 1, sz), ...user.map((p) => toWorld(ch, p)), W(sx - 1, sz), W(sx - 0.5, sz)];
  const centre = W(sx, sz);
  const ext = [centre, ...ctrl, centre];

  const P: Vec[] = [];
  // Station straight, entry to exit.
  const e0 = W(sx - 0.5, sz);
  for (let i = 0; i < 10; i++) P.push({ x: e0.x + (TILE * i) / 10, y: e0.y, z: e0.z });
  const stationEnd = P.length;
  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1]!;
    const p1 = ext[i]!;
    const p2 = ext[i + 1]!;
    const p3 = ext[i + 2]!;
    const d = Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z);
    const n = Math.max(2, Math.ceil(d / 0.2));
    for (let k = 0; k < n; k++) {
      const c = catmull(p0, p1, p2, p3, k / n);
      // Splines overshoot a little: never dip below the ground or above the sky limit.
      c.y = Math.min(WORLD.BASE + WORLD.LEVEL * MAX_H, Math.max(WORLD.BASE, c.y));
      P.push(c);
    }
  }
  P.push({ ...e0 });

  const cum: number[] = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1]! + Math.hypot(P[i]!.x - P[i - 1]!.x, P[i]!.y - P[i - 1]!.y, P[i]!.z - P[i - 1]!.z));
  const length = cum[cum.length - 1]!;

  // Segments: station | lift (first climb to its peak) | track | brake.
  const sStation = cum[stationEnd]!;
  // The first climb: from the station to where the track first falls 0.1 below its high point.
  let peak = stationEnd;
  for (let i = stationEnd, top = P[stationEnd]!.y; i < P.length; i++) {
    if (P[i]!.y > top) {
      top = P[i]!.y;
      peak = i;
    } else if (P[i]!.y < top - 0.1) break;
  }
  const hasLift = P[peak]!.y - WORLD.BASE > 0.2;
  const sBrake = Math.max(sStation + 0.5, length - 1.5 * TILE);
  const tileStart = [0];
  const types: PieceType[] = ['station'];
  if (hasLift && cum[peak]! < sBrake) {
    tileStart.push(sStation);
    types.push('lift');
    tileStart.push(cum[peak]!);
  } else tileStart.push(sStation);
  types.push('straight');
  tileStart.push(sBrake);
  types.push('brake');
  const tileAt = (s: number) => {
    let t = 0;
    for (let i = 0; i < tileStart.length; i++) if (tileStart[i]! <= s) t = i;
    return t;
  };
  const tileAtSample = cum.map(tileAt);

  // Banking from horizontal curvature and the energy-estimated speed, smoothed.
  const n = P.length;
  const top = hasLift ? P[peak]!.y : WORLD.BASE;
  const bank: number[] = new Array<number>(n).fill(0);
  const lean: Vec[] = P.map(() => ({ x: 0, y: 0, z: 0 }));
  for (let i = 1; i < n - 1; i++) {
    if (types[tileAtSample[i]!] === 'station') continue;
    const a = P[i - 1]!;
    const b = P[i]!;
    const c = P[i + 1]!;
    const t1x = b.x - a.x, t1z = b.z - a.z;
    const t2x = c.x - b.x, t2z = c.z - b.z;
    const l1 = Math.hypot(t1x, t1z) || 1e-6;
    const l2 = Math.hypot(t2x, t2z) || 1e-6;
    const kx = (t2x / l2 - t1x / l1) / ((l1 + l2) / 2);
    const kz = (t2z / l2 - t1z / l1) / ((l1 + l2) / 2);
    const k = Math.hypot(kx, kz);
    const v2 = BANK_VMIN * BANK_VMIN + 2 * 9.81 * 8 * Math.max(0, top - b.y);
    bank[i] = Math.min(BANK_MAX, Math.atan((v2 * (k / 8)) / 9.81));
    lean[i] = k > 1e-6 ? { x: kx / k, y: 0, z: kz / k } : { x: 0, y: 0, z: 0 };
  }
  const ups: Vec[] = [];
  for (let i = 0; i < n; i++) {
    let bx = 0, bz = 0, m = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) {
      bx += lean[j]!.x * bank[j]!;
      bz += lean[j]!.z * bank[j]!;
      m++;
    }
    bx /= m;
    bz /= m;
    const ang = Math.min(BANK_MAX, Math.hypot(bx, bz));
    const dl = Math.hypot(bx, bz) || 1;
    const sn = Math.sin(ang);
    ups.push({ x: (bx / dl) * sn, y: Math.cos(ang), z: (bz / dl) * sn });
  }

  const cells = P.map((p) => ({
    x: p.x / TILE + (ch.terrain.width - 1) / 2,
    z: p.z / TILE + (ch.terrain.height - 1) / 2,
    h: (p.y - WORLD.BASE) / WORLD.LEVEL,
  }));
  return { pts: P, ups, cum, tileAtSample, tileStart, length, types, cells, closed: true };
}

const OBSTACLE: Record<string, string> = { rock: 'the rocks', tree: 'an old tree', hill: 'the hill' };

/** Rules met along the track: obstacles, gorges, gusts, rockfall, worn rails. */
export function drawChecks(ch: Challenge, path: DrawPath): RideCheck[] {
  const out: RideCheck[] = [];
  let lastCell = '';
  const stationLen = path.tileStart[1] ?? 0;
  for (let i = 0; i < path.cells.length; i++) {
    const s = path.cum[i]!;
    if (s <= stationLen + 0.05 || s >= path.length - 0.05) continue;
    const c = path.cells[i]!;
    const gx = Math.round(c.x);
    const gz = Math.round(c.z);
    const id = `${gx},${gz}`;
    if (id === lastCell) continue;
    lastCell = id;
    const k = cellKind(ch, gx, gz);
    const low = c.h < 0.9;
    const inStation = Math.abs(c.x - ch.station.x) < 0.49 && Math.abs(c.z - ch.station.y) < 0.49;
    if (inStation && low) out.push({ s, kind: 'crash', name: 'the station' });
    else if (gx === ch.station.x && gz === ch.station.y) continue;
    else if (k && OBSTACLE[k] && low) out.push({ s, kind: 'crash', name: OBSTACLE[k] });
    else if (k === 'chasm' && low) out.push({ s, kind: 'chasm' });
    else if (k === 'gust' && c.h > 0.2) out.push({ s, kind: 'gust' });
    else if (k === 'rockfall') out.push({ s, kind: 'rockfall', minV: 13 });
    else if (k === 'worn') out.push({ s, kind: 'worn', maxV: 10.5 });
  }
  return out;
}

/** Track cost in coins: length plus support steel. */
export function drawCost(path: DrawPath): number {
  let support = 0;
  for (let i = 0; i < path.cells.length; i += 5) support += Math.max(0, path.cells[i]!.h);
  return Math.round((path.length / WORLD.TILE) * 2 + support * 0.6);
}

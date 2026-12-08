// Turns logical tiles into steel: curves, rails, ties, supports and the train path.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DX, DY, exitDir, opposite, rotCW } from '../../shared/core/pieces';
import { cellKind, key } from '../../shared/core/engine';
import type { Challenge, Dir, Evaluation, PieceType, Route, TileTrace } from '../../shared/core/types';
import { steelTexture, stoneTexture } from './textures';

export const TILE = 2;
export const BASE = 0.34;
export const LEVEL = 1.05;
export const HILL = 0.62;

export function cellCenter(ch: Challenge, x: number, y: number): THREE.Vector3 {
  return new THREE.Vector3((x - (ch.terrain.width - 1) / 2) * TILE, 0, (y - (ch.terrain.height - 1) / 2) * TILE);
}

export const dirVec = (d: Dir): THREE.Vector3 => new THREE.Vector3(DX[d] ?? 0, 0, DY[d] ?? 0);

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Normalised height (0..1) along a slope built from two equal circular arcs,
 * the gentlest curvature that fits a tile: valley then crest for a climb.
 */
function arcSlope(u: number, h: number): number {
  if (h <= 0) return smooth(u);
  const L = TILE;
  const r = (L * L + h * h) / (4 * h);
  const x = L * u;
  const y = x <= L / 2 ? r - Math.sqrt(Math.max(0, r * r - x * x)) : h - (r - Math.sqrt(Math.max(0, r * r - (L - x) * (L - x))));
  return y / h;
}

/** Loop height is 2·LOOP_R; LOOP_RX shapes the entry (wide) and crown. */
export const LOOP_R = 0.625;
const LOOP_RX = 0.8;

export type Sampled = { pts: THREE.Vector3[]; ups: THREE.Vector3[] };

/** Sample a tile's centre-line in world space, with an up vector per sample. */
export function sampleTile(ch: Challenge, t: Pick<TileTrace, 'x' | 'y' | 'type' | 'inDir' | 'outDir' | 'hIn' | 'hOut'>): Sampled {
  const c = cellCenter(ch, t.x, t.y);
  const fin = dirVec(t.inDir);
  const fout = dirVec(t.outDir);
  const entry = c.clone().addScaledVector(fin, -TILE / 2);
  const exit = c.clone().addScaledVector(fout, TILE / 2);
  const Y = new THREE.Vector3(0, 1, 0);
  const pts: THREE.Vector3[] = [];
  const ups: THREE.Vector3[] = [];
  const dh = Math.abs(t.hOut - t.hIn) * LEVEL;
  const yAt = (u: number) => BASE + LEVEL * t.hIn + (t.hOut - t.hIn) * LEVEL * arcSlope(u, dh);

  if (t.type === 'turn') {
    const C = c.clone().addScaledVector(fout, TILE / 2).addScaledVector(fin, -TILE / 2);
    const a = entry.clone().sub(C);
    const b = exit.clone().sub(C);
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const phi = (u * Math.PI) / 2;
      const p = C.clone().addScaledVector(a, Math.cos(phi)).addScaledVector(b, Math.sin(phi));
      p.y = yAt(u);
      pts.push(p);
      ups.push(Y.clone());
    }
    return { pts, ups };
  }

  if (t.type === 'loop') {
    const R = LOOP_R;
    const W = 0.34;
    // Ease the sideways offset in and out so the loop has no kink at its ends.
    const ramp = (th: number) => smooth(Math.min(1, th / 1.1)) * smooth(Math.min(1, (Math.PI * 2 - th) / 1.1));
    const side = new THREE.Vector3().crossVectors(fin, Y).normalize();
    const n = 72;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const th = u * Math.PI * 2;
      const p = entry
        .clone()
        .addScaledVector(fin, TILE * u + LOOP_RX * Math.sin(th))
        .addScaledVector(side, W * Math.sin(th) * ramp(th));
      p.y = yAt(0) + R * (1 - Math.cos(th));
      pts.push(p);
    }
    // Rotation-minimising frames through the inversion.
    let up = Y.clone();
    for (let i = 0; i <= n; i++) {
      const a = pts[Math.max(0, i - 1)]!;
      const b = pts[Math.min(n, i + 1)]!;
      const T = b.clone().sub(a).normalize();
      up = up.clone().addScaledVector(T, -up.dot(T)).normalize();
      ups.push(up.clone());
    }
    return { pts, ups };
  }

  const n = t.hIn !== t.hOut ? 20 : 6;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const p = entry.clone().lerp(exit, u);
    p.y = yAt(u);
    pts.push(p);
  }
  for (let i = 0; i <= n; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(n, i + 1)]!;
    const T = b.clone().sub(a).normalize();
    ups.push(Y.clone().addScaledVector(T, -Y.dot(T)).normalize());
  }
  return { pts, ups };
}

/** Render data for every placed piece, including ones not yet on the chain. */
export function displayTiles(ch: Challenge, route: Route, ev: Evaluation): TileTrace[] {
  const out: TileTrace[] = [...ev.trace.tiles];
  const done = new Set(out.map((t) => key(t.x, t.y)));
  const byKey = new Map(route.map((p) => [key(p.x, p.y), p]));

  // Backward chain from the station entrance: heights flow in reverse.
  let x = ch.station.x - 1;
  let y = ch.station.y;
  let outDir: Dir = 1;
  let hOut = 0;
  for (let i = 0; i < 64; i++) {
    const p = byKey.get(key(x, y));
    if (!p || done.has(key(x, y))) break;
    let inDir: Dir | null = null;
    for (const d of [0, 1, 2, 3] as Dir[]) if (exitDir(p.type, p.rot, d) === outDir) inDir = d;
    if (inDir === null) break;
    const hIn = Math.max(0, p.type === 'lift' ? hOut - 1 : p.type === 'drop' ? hOut + 1 : hOut);
    out.push({ x, y, type: p.type, rot: p.rot, inDir, outDir, hIn, hOut, speedIn: 0, speedOut: 0 });
    done.add(key(x, y));
    x -= DX[inDir] ?? 0;
    y -= DY[inDir] ?? 0;
    outDir = inDir;
    hOut = hIn;
  }

  for (const p of route) {
    if (done.has(key(p.x, p.y))) continue;
    let inDir: Dir = p.rot;
    let o: Dir = p.rot;
    if (p.type === 'turn') {
      inDir = opposite(p.rot);
      o = rotCW(p.rot);
    }
    const hIn = p.type === 'drop' ? 1 : 0;
    const hO = p.type === 'lift' ? 1 : 0;
    out.push({ x: p.x, y: p.y, type: p.type, rot: p.rot, inDir, outDir: o, hIn, hOut: hO, speedIn: 0, speedOut: 0 });
  }
  return out;
}

// ---------- Materials ----------
export type TrackMaterials = {
  rail: THREE.MeshStandardMaterial;
  spine: THREE.MeshStandardMaterial;
  tie: THREE.MeshStandardMaterial;
  support: THREE.MeshStandardMaterial;
  footing: THREE.MeshStandardMaterial;
  brake: THREE.MeshStandardMaterial;
  chain: THREE.MeshStandardMaterial;
};

let MATS: TrackMaterials | null = null;
export function trackMaterials(): TrackMaterials {
  if (MATS) return MATS;
  const steelRed = steelTexture('#a33d2b');
  const steelGreen = steelTexture('#2f5a4c');
  MATS = {
    // Two-tone steel: glossy red running rails on a maroon spine, green supports.
    rail: new THREE.MeshStandardMaterial({ map: steelRed, color: 0xffffff, metalness: 0.6, roughness: 0.32 }),
    spine: new THREE.MeshStandardMaterial({ map: steelTexture('#5e231b'), color: 0xffffff, metalness: 0.5, roughness: 0.5 }),
    tie: new THREE.MeshStandardMaterial({ color: 0x3a2f2a, metalness: 0.4, roughness: 0.6 }),
    support: new THREE.MeshStandardMaterial({ map: steelGreen, color: 0xffffff, metalness: 0.45, roughness: 0.55 }),
    footing: new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xd6d0c4, roughness: 0.95 }),
    brake: new THREE.MeshStandardMaterial({ color: 0xe0782f, metalness: 0.4, roughness: 0.4, emissive: 0x3a1500 }),
    chain: new THREE.MeshStandardMaterial({ color: 0x2a2725, metalness: 0.8, roughness: 0.35 }),
  };
  return MATS;
}

export function ghostMaterial(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.55, roughness: 0.4, metalness: 0.1, emissive: color, emissiveIntensity: 0.35, depthWrite: false });
}

const GAUGE = 0.17;

export function tube(points: THREE.Vector3[], radius: number, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'centripetal');
  return new THREE.TubeGeometry(curve, Math.max(4, points.length * 2), radius, 6, closed);
}

/** Build the steel for one tile. `mat` overrides every material (ghost previews). */
export function buildTileMesh(ch: Challenge, t: TileTrace, mat?: THREE.Material): THREE.Group {
  const M = trackMaterials();
  const g = new THREE.Group();
  const { pts, ups } = sampleTile(ch, t);
  const left: THREE.Vector3[] = [];
  const right: THREE.Vector3[] = [];
  const spine: THREE.Vector3[] = [];
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const T = b.clone().sub(a).normalize();
    tangents.push(T);
    const U = ups[i]!;
    const B = new THREE.Vector3().crossVectors(T, U).normalize();
    left.push(pts[i]!.clone().addScaledVector(B, GAUGE));
    right.push(pts[i]!.clone().addScaledVector(B, -GAUGE));
    spine.push(pts[i]!.clone().addScaledVector(U, -0.15));
  }
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, shadow = true) => {
    const mesh = new THREE.Mesh(geo, mat ?? m);
    mesh.castShadow = shadow && !mat;
    mesh.receiveShadow = !mat;
    g.add(mesh);
    return mesh;
  };
  add(tube(left, 0.042), M.rail);
  add(tube(right, 0.042), M.rail);
  add(tube(spine, 0.075), M.spine);

  // Welded cross-ties: a flat bar under both rails, with two struts down to the
  // spine, so the rails visibly hang off the box spine like real steel track.
  const ties: THREE.BufferGeometry[] = [];
  const struts: THREE.BufferGeometry[] = [];
  const fins: THREE.BufferGeometry[] = [];
  const tieGeo = new THREE.BoxGeometry(GAUGE * 2 + 0.07, 0.028, 0.045);
  const strutLen = Math.hypot(GAUGE * 0.8, 0.1);
  const strutGeo = new THREE.BoxGeometry(0.024, strutLen, 0.03);
  const strutAng = Math.atan2(GAUGE * 0.8, 0.1);
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += pts[i]!.distanceTo(pts[i - 1]!);
    if (acc < 0.2 && i !== pts.length - 1) continue;
    acc = 0;
    const T = tangents[i]!;
    const U = ups[i]!;
    const B = new THREE.Vector3().crossVectors(T, U).normalize();
    const m4 = new THREE.Matrix4().makeBasis(B, U, T.clone().negate());
    m4.setPosition(pts[i]!.clone().addScaledVector(U, -0.05));
    ties.push(tieGeo.clone().applyMatrix4(m4));
    for (const side of [-1, 1]) {
      const local = new THREE.Matrix4()
        .makeTranslation(side * GAUGE * 0.42, -0.05, 0)
        .multiply(new THREE.Matrix4().makeRotationZ(side * strutAng));
      struts.push(strutGeo.clone().applyMatrix4(m4.clone().multiply(local)));
    }
    // Brake fins / chain links ride on the ties.
    if (t.type === 'brake') fins.push(new THREE.BoxGeometry(0.05, 0.09, 0.14).applyMatrix4(m4.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.06, 0))));
  }
  if (ties.length) add(mergeGeometries(ties)!, M.tie);
  if (struts.length) add(mergeGeometries(struts)!, M.spine);
  if (fins.length) add(mergeGeometries(fins)!, M.brake, false);
  if (t.type === 'lift') {
    const chain = spine.map((p, i) => p.clone().addScaledVector(ups[i]!, 0.12));
    add(tube(chain, 0.03), M.chain, false);
  }

  // Supports down to the ground (skip the loop's interior): flanged steel
  // columns on base plates and concrete piers, cross-braced when tall.
  const kind = cellKind(ch, t.x, t.y);
  const ground = kind === 'hill' ? HILL : kind === 'chasm' ? -3.3 : kind === 'water' || kind === 'bridge' ? -0.1 : 0;
  const steel: THREE.BufferGeometry[] = [];
  const concrete: THREE.BufferGeometry[] = [];
  const pier = (x: number, z: number) => {
    concrete.push(new THREE.CylinderGeometry(0.1, 0.13, 0.14, 12).translate(x, ground + 0.05, z));
    steel.push(new THREE.BoxGeometry(0.15, 0.02, 0.15).translate(x, ground + 0.13, z));
  };
  const column = (x: number, z: number, y0: number, y1: number, r0: number, r1: number) => {
    steel.push(new THREE.CylinderGeometry(r1, r0, y1 - y0, 10).translate(x, (y0 + y1) / 2, z));
  };
  const supportAt = (i: number) => {
    const p = spine[i]!;
    const top = p.y - 0.05;
    const base = ground + 0.13;
    const h = top - base;
    if (h < 0.06) return;
    // Saddle under the spine.
    steel.push(new THREE.CylinderGeometry(0.075, 0.06, 0.04, 10).translate(p.x, top - 0.01, p.z));
    if (h < 0.7) {
      column(p.x, p.z, base, top, 0.055, 0.045);
      pier(p.x, p.z);
      return;
    }
    // Tall: two raked legs across the track, joined by horizontal and X braces.
    const T = tangents[i]!;
    const side = new THREE.Vector3(-T.z, 0, T.x).normalize();
    const spread = Math.min(0.3, 0.12 + h * 0.08);
    const feet = [-1, 1].map((k) => p.clone().addScaledVector(side, k * spread));
    for (const f of feet) {
      const leg = new THREE.Vector3(p.x - f.x, top - base, p.z - f.z);
      const len = leg.length();
      const g2 = new THREE.CylinderGeometry(0.035, 0.045, len, 8);
      g2.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), leg.clone().normalize()));
      g2.translate((f.x + p.x) / 2, (base + top) / 2, (f.z + p.z) / 2);
      steel.push(g2);
      pier(f.x, f.z);
    }
    const levels = Math.max(1, Math.floor(h / 0.55));
    for (let k = 1; k <= levels; k++) {
      const y = base + (h * k) / (levels + 1);
      const w = spread * (1 - (y - base) / h) * 2;
      const bar = new THREE.CylinderGeometry(0.016, 0.016, w, 6).rotateZ(Math.PI / 2);
      bar.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), side));
      steel.push(bar.translate(p.x, y, p.z));
    }
  };
  if (t.type === 'loop') {
    supportAt(0);
    supportAt(pts.length - 1);
    // Loop crown brace
    // Crown brace: two raked legs straddling the track below, so the train
    // passes between them instead of through a centre column.
    const top = pts[Math.floor(pts.length / 2)]!;
    const T = tangents[0]!;
    const side = new THREE.Vector3(-T.z, 0, T.x).normalize();
    const crown = top.clone().addScaledVector(ups[Math.floor(pts.length / 2)]!, 0.12);
    for (const k of [-1, 1]) {
      const f = top.clone().addScaledVector(side, k * 0.5).setY(ground + 0.13);
      const leg = crown.clone().sub(f);
      const g2 = new THREE.CylinderGeometry(0.035, 0.05, leg.length(), 8);
      g2.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), leg.clone().normalize()));
      g2.translate((f.x + crown.x) / 2, (f.y + crown.y) / 2, (f.z + crown.z) / 2);
      steel.push(g2);
      pier(f.x, f.z);
    }
  } else if (t.hIn !== t.hOut) {
    supportAt(Math.floor(pts.length * 0.3));
    supportAt(Math.floor(pts.length * 0.75));
  } else {
    supportAt(Math.floor(pts.length / 2));
  }
  if (steel.length) add(mergeGeometries(steel)!, M.support);
  if (concrete.length) add(mergeGeometries(concrete)!, M.footing);
  return g;
}

// ---------- Train path ----------
export class TrainPath {
  pts: THREE.Vector3[] = [];
  ups: THREE.Vector3[] = [];
  cum: number[] = [];
  tileAtSample: number[] = [];
  /** Arc length at which each tile starts. */
  tileStart: number[] = [];
  length = 0;

  constructor(ch: Challenge, tiles: TileTrace[]) {
    tiles.forEach((t, ti) => {
      const s = sampleTile(ch, t);
      const start = this.pts.length === 0 ? 0 : 1;
      this.tileStart.push(this.cum.length ? this.cum[this.cum.length - 1]! : 0);
      for (let i = start; i < s.pts.length; i++) {
        const p = s.pts[i]!;
        const prev = this.pts[this.pts.length - 1];
        this.cum.push(prev ? this.cum[this.cum.length - 1]! + prev.distanceTo(p) : 0);
        this.pts.push(p);
        this.ups.push(s.ups[i]!);
        this.tileAtSample.push(ti);
      }
    });
    this.length = this.cum[this.cum.length - 1] ?? 0;
  }

  /** A train path over a drawn track's samples. */
  static fromDraw(d: { pts: { x: number; y: number; z: number }[]; ups: { x: number; y: number; z: number }[]; cum: number[]; tileAtSample: number[]; tileStart: number[]; length: number }): TrainPath {
    const p = new TrainPath(null as unknown as Challenge, []);
    p.pts = d.pts.map((v) => new THREE.Vector3(v.x, v.y, v.z));
    p.ups = d.ups.map((v) => new THREE.Vector3(v.x, v.y, v.z));
    p.cum = [...d.cum];
    p.tileAtSample = [...d.tileAtSample];
    p.tileStart = [...d.tileStart];
    p.length = d.length;
    return p;
  }

  /** Position, tangent and up at arc length s (wraps around the circuit). */
  sample(s: number, out: { pos: THREE.Vector3; tan: THREE.Vector3; up: THREE.Vector3 }) {
    const L = this.length || 1;
    let d = ((s % L) + L) % L;
    let lo = 0;
    let hi = this.cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid]! <= d) lo = mid;
      else hi = mid;
    }
    const a = this.cum[lo]!;
    const b = this.cum[hi]!;
    const u = b > a ? (d - a) / (b - a) : 0;
    d = u;
    out.pos.copy(this.pts[lo]!).lerp(this.pts[hi]!, d);
    out.tan.copy(this.pts[hi]!).sub(this.pts[lo]!).normalize();
    out.up.copy(this.ups[lo]!).lerp(this.ups[hi]!, d).normalize();
    return lo;
  }

  tileAt(s: number): number {
    const L = this.length || 1;
    const d = ((s % L) + L) % L;
    let idx = 0;
    for (let i = 0; i < this.tileStart.length; i++) if (this.tileStart[i]! <= d) idx = i;
    return idx;
  }
}

export const PIECE_COLORS: Record<PieceType, string> = {
  station: '#2f6b57',
  straight: '#857f6e',
  turn: '#c46e48',
  lift: '#b87d3c',
  drop: '#b8742c',
  loop: '#a8432f',
  scenic: '#2a8a8a',
  brake: '#557a94',
};

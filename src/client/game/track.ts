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

function tube(points: THREE.Vector3[], radius: number, closed = false) {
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
  add(tube(left, 0.045), M.rail);
  add(tube(right, 0.045), M.rail);
  add(tube(spine, 0.075), M.spine);

  // Ties along the curve.
  const ties: THREE.BufferGeometry[] = [];
  const tieGeo = new THREE.BoxGeometry(GAUGE * 2 + 0.12, 0.05, 0.07);
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += pts[i]!.distanceTo(pts[i - 1]!);
    if (acc < 0.24 && i !== pts.length - 1) continue;
    acc = 0;
    const T = tangents[i]!;
    const U = ups[i]!;
    const B = new THREE.Vector3().crossVectors(T, U).normalize();
    const m4 = new THREE.Matrix4().makeBasis(B, U, T.clone().negate());
    m4.setPosition(pts[i]!.clone().addScaledVector(U, -0.07));
    ties.push(tieGeo.clone().applyMatrix4(m4));
    // Brake fins / chain links ride on the ties.
    if (t.type === 'brake') {
      const fin = new THREE.BoxGeometry(0.05, 0.09, 0.14).applyMatrix4(m4.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.06, 0)));
      add(fin, M.brake, false);
    }
  }
  if (ties.length) add(mergeGeometries(ties)!, M.tie);
  if (t.type === 'lift') {
    const chain = spine.map((p, i) => p.clone().addScaledVector(ups[i]!, 0.12));
    add(tube(chain, 0.03), M.chain, false);
  }

  // Supports down to the ground (skip the loop's interior).
  const kind = cellKind(ch, t.x, t.y);
  const ground = kind === 'hill' ? HILL : kind === 'water' || kind === 'bridge' ? -0.1 : 0;
  const supportAt = (i: number) => {
    const p = spine[i]!;
    const top = p.y - 0.05;
    const h = top - ground;
    if (h < 0.12) return;
    const col = new THREE.CylinderGeometry(0.045, 0.06, h, 10).translate(p.x, ground + h / 2, p.z);
    add(col, M.support);
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 10).translate(p.x, top - 0.02, p.z), M.support, false);
    const foot = new THREE.BoxGeometry(0.26, 0.12, 0.26).translate(p.x, ground + 0.05, p.z);
    add(foot, M.footing);
  };
  if (t.type === 'loop') {
    supportAt(0);
    supportAt(pts.length - 1);
    // Loop crown brace
    const top = pts[Math.floor(pts.length / 2)]!;
    const h = top.y - ground;
    const col = new THREE.CylinderGeometry(0.04, 0.07, h, 8).translate(top.x, ground + h / 2, top.z);
    add(col, M.support);
  } else if (t.hIn !== t.hOut) {
    supportAt(Math.floor(pts.length * 0.3));
    supportAt(Math.floor(pts.length * 0.75));
  } else {
    supportAt(Math.floor(pts.length / 2));
  }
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

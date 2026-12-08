// Steel for a drawn track: rails, spine, ties, chain lift, brake fins and supports
// down to the ground, built from the DrawPath samples.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Challenge } from '../../shared/core/types';
import { groundAt, type DrawPath } from '../../shared/core/draw';
import { trackMaterials, tube } from './track';

const GAUGE = 0.17;

/** Split the samples into runs of one segment type (tubes per run keep chain and fins apart). */
function runs(path: DrawPath): { type: string; from: number; to: number }[] {
  const out: { type: string; from: number; to: number }[] = [];
  for (let i = 0; i < path.pts.length; i++) {
    const type = path.types[path.tileAtSample[i]!] ?? 'straight';
    const last = out[out.length - 1];
    if (last && last.type === type) last.to = i;
    else out.push({ type, from: last ? last.to : i, to: i });
  }
  return out;
}

export function buildDrawMesh(ch: Challenge, path: DrawPath, mat?: THREE.Material): THREE.Group {
  const M = trackMaterials();
  const g = new THREE.Group();
  const P = path.pts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
  const U = path.ups.map((u) => new THREE.Vector3(u.x, u.y, u.z));
  const n = P.length;
  if (n < 2) return g;
  const T = P.map((_, i) => P[Math.min(n - 1, i + 1)]!.clone().sub(P[Math.max(0, i - 1)]!).normalize());
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, shadow = true) => {
    const mesh = new THREE.Mesh(geo, mat ?? m);
    mesh.castShadow = shadow && !mat;
    mesh.receiveShadow = !mat;
    g.add(mesh);
  };
  const side = (i: number) => new THREE.Vector3().crossVectors(T[i]!, U[i]!).normalize();
  const left = P.map((p, i) => p.clone().addScaledVector(side(i), GAUGE));
  const right = P.map((p, i) => p.clone().addScaledVector(side(i), -GAUGE));
  const spine = P.map((p, i) => p.clone().addScaledVector(U[i]!, -0.15));
  add(tube(left, 0.042), M.rail);
  add(tube(right, 0.042), M.rail);
  add(tube(spine, 0.075), M.spine);

  const ties: THREE.BufferGeometry[] = [];
  const fins: THREE.BufferGeometry[] = [];
  const tieGeo = new THREE.BoxGeometry(GAUGE * 2 + 0.07, 0.028, 0.045);
  const steel: THREE.BufferGeometry[] = [];
  const concrete: THREE.BufferGeometry[] = [];
  let acc = 0;
  let supAcc = 0.6;
  for (let i = 1; i < n; i++) {
    const d = P[i]!.distanceTo(P[i - 1]!);
    acc += d;
    supAcc += d;
    const type = path.types[path.tileAtSample[i]!];
    if (acc >= 0.2) {
      acc = 0;
      const B = side(i);
      const m4 = new THREE.Matrix4().makeBasis(B, U[i]!, T[i]!.clone().negate());
      m4.setPosition(P[i]!.clone().addScaledVector(U[i]!, -0.05));
      ties.push(tieGeo.clone().applyMatrix4(m4));
      if (type === 'brake') fins.push(new THREE.BoxGeometry(0.05, 0.09, 0.14).applyMatrix4(m4.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.06, 0))));
    }
    // Supports every ~1.3 units (not under the station, which has its own deck).
    if (supAcc >= 1.3 && type !== 'station') {
      supAcc = 0;
      const p = spine[i]!;
      const ground = groundAt(ch, p.x, p.z);
      const base = (ground.water ? -0.1 : ground.y) + 0.13;
      const top = p.y - 0.05;
      const h = top - base;
      if (h < 0.06) continue;
      steel.push(new THREE.CylinderGeometry(0.075, 0.06, 0.04, 10).translate(p.x, top - 0.01, p.z));
      steel.push(new THREE.CylinderGeometry(h > 0.7 ? 0.06 : 0.045, h > 0.7 ? 0.075 : 0.055, h, 10).translate(p.x, (base + top) / 2, p.z));
      concrete.push(new THREE.CylinderGeometry(0.1, 0.13, 0.14, 12).translate(p.x, base - 0.08, p.z));
      if (h > 0.9) {
        const levels = Math.floor(h / 0.6);
        const sd = new THREE.Vector3(-T[i]!.z, 0, T[i]!.x).normalize();
        for (let k = 1; k <= levels; k++) {
          const y = base + (h * k) / (levels + 1);
          const bar = new THREE.CylinderGeometry(0.016, 0.016, 0.34, 6).rotateZ(Math.PI / 2);
          bar.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), sd));
          steel.push(bar.translate(p.x, y, p.z));
        }
      }
    }
  }
  if (ties.length) add(mergeGeometries(ties)!, M.tie);
  if (fins.length) add(mergeGeometries(fins)!, M.brake, false);
  for (const r of runs(path)) {
    if (r.type !== 'lift' || r.to - r.from < 2) continue;
    const chain = spine.slice(r.from, r.to + 1).map((p, k) => p.clone().addScaledVector(U[r.from + k]!, 0.12));
    add(tube(chain, 0.03), M.chain, false);
  }
  if (steel.length) add(mergeGeometries(steel)!, M.support);
  if (concrete.length) add(mergeGeometries(concrete)!, M.footing);
  return g;
}

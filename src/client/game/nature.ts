// Natural forms for the realistic-miniature look: clustered leafy crowns,
// tiered conifers, tapered trunks and grass tufts. All procedural.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** Small deterministic RNG. */
export function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Cheap 3-D value noise from sines: smooth, deterministic, good enough for foliage. */
const n3 = (x: number, y: number, z: number) =>
  Math.sin(x * 1.7 + Math.sin(y * 2.3) * 1.3) * Math.cos(z * 1.9 + Math.cos(x * 1.1) * 1.2) * 0.5 +
  Math.sin(x * 4.1 + y * 3.7 + z * 2.9) * 0.25;

/**
 * Bake foliage shading into vertex colours: darker underneath and inside
 * (fake ambient occlusion), lighter on top, with leafy dapple.
 */
function shadeFoliage(g: THREE.BufferGeometry, centre: THREE.Vector3, height: number) {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const up = THREE.MathUtils.clamp((v.y - (centre.y - height / 2)) / height, 0, 1);
    const out = THREE.MathUtils.clamp(v.clone().sub(centre).setY(0).length() / (height * 0.6), 0, 1);
    const dapple = 0.9 + 0.2 * n3(v.x * 6, v.y * 6, v.z * 6);
    const l = (0.45 + 0.45 * up + 0.2 * out) * dapple;
    col[i * 3] = l * 0.96;
    col[i * 3 + 1] = l;
    col[i * 3 + 2] = l * 0.9;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** Weld shared vertices so normals are smooth (non-indexed parts arrive faceted). */
function smooth(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return m;
}

/** A broadleaf crown: overlapping lumpy spheres, unit-ish size, base at y=0. */
export function leafyCrown(seed: number, detail = 2): THREE.BufferGeometry {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const lobes = 5 + Math.floor(r() * 3);
  for (let i = 0; i < lobes; i++) {
    const rad = i === 0 ? 0.55 : 0.32 + r() * 0.2;
    const g = new THREE.IcosahedronGeometry(rad, detail);
    const a = r() * Math.PI * 2;
    const d = i === 0 ? 0 : 0.28 + r() * 0.18;
    const y = i === 0 ? 0.55 : 0.35 + r() * 0.55;
    g.translate(Math.cos(a) * d, y, Math.sin(a) * d);
    parts.push(g);
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  // Lumpy surface so silhouettes read as foliage, not balls.
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + 0.12 * n3(v.x * 5 + seed, v.y * 5, v.z * 5);
    pos.setXYZ(i, v.x * k, v.y * (0.96 + 0.04 * k), v.z * k);
  }
  const out = smooth(g);
  shadeFoliage(out, new THREE.Vector3(0, 0.6, 0), 1.3);
  return out;
}

/** A conifer: drooping tiers that narrow upward, base at y=0. */
export function conifer(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const tiers: THREE.BufferGeometry[] = [];
  const n = 5;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const rad = THREE.MathUtils.lerp(0.62, 0.16, t);
    const h = THREE.MathUtils.lerp(0.62, 0.42, t);
    const g = new THREE.ConeGeometry(rad, h, 12, 3, false);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let j = 0; j < pos.count; j++) {
      v.fromBufferAttribute(pos, j);
      // Ragged, slightly drooping tier edges.
      const edge = Math.max(0, -v.y / h + 0.5);
      const a = Math.atan2(v.z, v.x);
      const k = 1 + 0.16 * edge * Math.sin(a * 7 + seed + i) + 0.05 * r();
      pos.setXYZ(j, v.x * k, v.y - edge * 0.06, v.z * k);
    }
    g.translate(0, 0.22 + i * 0.3 + h / 2, 0);
    tiers.push(g.toNonIndexed());
  }
  const g = smooth(mergeGeometries(tiers)!);
  shadeFoliage(g, new THREE.Vector3(0, 0.9, 0), 1.8);
  return g;
}

/** Tapered, slightly bent trunk with two branch stubs, base at y=0, height 1. */
export function trunk(): THREE.BufferGeometry {
  const main = new THREE.CylinderGeometry(0.05, 0.11, 1, 7, 4).translate(0, 0.5, 0);
  const pos = main.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setX(i, pos.getX(i) + Math.sin(y * 2.4) * 0.03);
    // Root flare.
    if (y < 0.08) {
      const f = 1 + (0.08 - y) * 4;
      pos.setX(i, pos.getX(i) * f);
      pos.setZ(i, pos.getZ(i) * f);
    }
  }
  const b1 = new THREE.CylinderGeometry(0.02, 0.035, 0.38, 5).rotateZ(-0.9).translate(0.14, 0.72, 0);
  const b2 = new THREE.CylinderGeometry(0.02, 0.03, 0.3, 5).rotateZ(0.8).rotateY(2).translate(-0.06, 0.62, 0.1);
  const g = mergeGeometries([main.toNonIndexed(), b1.toNonIndexed(), b2.toNonIndexed()])!;
  g.computeVertexNormals();
  return g;
}

/** Alpha texture of grass blades for tuft cards. */
let GRASS_TEX: THREE.CanvasTexture | null = null;
export function grassBladeTexture(): THREE.CanvasTexture {
  if (GRASS_TEX) return GRASS_TEX;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const r = rng(11);
  for (let i = 0; i < 22; i++) {
    const x = 6 + r() * 52;
    const h = 30 + r() * 32;
    const lean = (r() - 0.5) * 18;
    const shade = 150 + Math.floor(r() * 80);
    g.fillStyle = `rgb(${Math.floor(shade * 0.55)},${shade},${Math.floor(shade * 0.35)})`;
    g.beginPath();
    g.moveTo(x - 2.2, 64);
    g.quadraticCurveTo(x + lean * 0.4, 64 - h * 0.6, x + lean, 64 - h);
    g.quadraticCurveTo(x + lean * 0.4 + 1, 64 - h * 0.6, x + 2.2, 64);
    g.fill();
  }
  GRASS_TEX = new THREE.CanvasTexture(c);
  GRASS_TEX.colorSpace = THREE.SRGBColorSpace;
  return GRASS_TEX;
}

/** Two crossed quads, base at y=0. */
export function tuftGeometry(): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(0.34, 0.22).translate(0, 0.11, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  return mergeGeometries([a, b])!;
}

/** A saguaro: ribbed column with two upturned arms, base at y=0, ~1.4 tall. */
export function cactus(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const ribbed = (rad: number, h: number) => {
    const g = new THREE.CylinderGeometry(rad, rad * 1.05, h, 14, 6);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getZ(i), pos.getX(i));
      const k = 1 + 0.09 * Math.cos(a * 7);
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
    }
    return g;
  };
  const top = (rad: number) => new THREE.SphereGeometry(rad * 1.02, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const parts: THREE.BufferGeometry[] = [];
  const H = 1.1 + r() * 0.4;
  parts.push(ribbed(0.11, H).translate(0, H / 2, 0), top(0.11).translate(0, H, 0));
  for (const side of [-1, 1]) {
    if (r() < 0.2) continue;
    const y0 = 0.35 + r() * 0.35;
    const reach = 0.2 + r() * 0.06;
    const up = 0.25 + r() * 0.25;
    parts.push(ribbed(0.065, reach).rotateZ(Math.PI / 2).translate((side * reach) / 2, y0, 0));
    parts.push(ribbed(0.065, up).translate(side * reach, y0 + up / 2, 0), top(0.065).translate(side * reach, y0 + up, 0));
  }
  const g = smooth(mergeGeometries(parts.map((p) => p.toNonIndexed()))!);
  shadeFoliage(g, new THREE.Vector3(0, 0.7, 0), 1.6);
  return g;
}

/** A low, dry desert shrub: a flattened clump, base at y=0. */
export function desertShrub(seed: number): THREE.BufferGeometry {
  const g = leafyCrown(seed, 1);
  g.scale(0.7, 0.42, 0.7);
  return g;
}

/**
 * A weathered rock outcrop: overlapping craggy blocks with horizontal strata
 * baked into vertex colours. Base at y=0, roughly 1 wide and 1.2 tall.
 */
export function crag(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  // Fractured blocks: a tall back slab, a leaning pillar, and broken chunks.
  const spec: [number, number, number, number, number, number, number][] = [
    // w, h, d, x, z, tiltX, tiltZ
    [0.7, 1.1, 0.45, 0, -0.08, 0.05, 0.04],
    [0.34, 0.85, 0.32, 0.36, 0.08, -0.08, -0.12],
    [0.4, 0.55, 0.36, -0.33, 0.12, 0.1, 0.1],
    [0.3, 0.3, 0.28, 0.1, 0.32, 0.25, -0.2],
    [0.22, 0.2, 0.2, -0.12, 0.42, 0.4, 0.3],
  ];
  for (const [w, h, d, x, z, tx, tz] of spec) {
    const g = new THREE.BoxGeometry(w, h, d, 2, 3, 2);
    // Jitter every vertex so faces break into irregular planes.
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const top = pos.getY(i) > h / 2 - 0.01 ? 1 : 0;
      pos.setXYZ(i, pos.getX(i) * (0.85 + r() * 0.3), pos.getY(i) + (r() - 0.5) * 0.06 - top * r() * 0.12, pos.getZ(i) * (0.85 + r() * 0.3));
    }
    g.rotateX(tx);
    g.rotateZ(tz);
    g.rotateY((r() - 0.5) * 0.6);
    g.translate(x, h / 2 - 0.02, z);
    parts.push(g.toNonIndexed());
  }
  const g = mergeGeometries(parts)!;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  g.computeVertexNormals(); // faceted on purpose
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const a1 = new THREE.Color('#8f7f6c');
  const a2 = new THREE.Color('#b3a38c');
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const band = 0.5 + 0.5 * Math.sin(v.y * 22 + n3(v.x * 2, 0, v.z * 2) * 2);
    const crack = Math.abs(Math.sin(v.x * 17 + v.z * 11 + seed)) < 0.12 ? 0.7 : 1;
    c.copy(a1).lerp(a2, band).multiplyScalar((0.62 + 0.38 * Math.min(1, v.y / 0.8)) * crack);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

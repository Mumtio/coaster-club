// Small still renders of real game models (track pieces, a car with its rider)
// for the help card. Rendered once with a throwaway renderer, then cached.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { BuildPiece, Challenge, Dir, PieceType } from '../../shared/core/types';
import { buildTileMesh, cellCenter, TILE } from './track';
import { Train } from './train';
import { woodTexture, stoneTexture } from './textures';
import { trunk, leafyCrown, cactus } from './nature';

export type Thumbs = Partial<Record<PieceType | 'car', string>>;

let cache: { id: string; thumbs: Thumbs } | null = null;

const SHAPE: Record<PieceType, { out: Dir; hIn: number; hOut: number }> = {
  station: { out: 1, hIn: 0, hOut: 0 },
  straight: { out: 1, hIn: 0, hOut: 0 },
  turn: { out: 0, hIn: 0, hOut: 0 },
  lift: { out: 1, hIn: 0, hOut: 1 },
  drop: { out: 1, hIn: 1, hOut: 0 },
  loop: { out: 1, hIn: 0, hOut: 0 },
  scenic: { out: 1, hIn: 0, hOut: 0 },
  brake: { out: 1, hIn: 0, hOut: 0 },
};

/** Render thumbnails as data URLs. Returns {} if WebGL is unavailable. */
export function renderThumbs(ch: Challenge, types: readonly BuildPiece[], w = 168, h = 112): Thumbs {
  if (cache && cache.id === ch.id) return cache.thumbs;
  const thumbs: Thumbs = {};
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return thumbs;
  }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(w, h, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const scene = new THREE.Scene();
  scene.environment = env;
  scene.environmentIntensity = 0.35;
  scene.add(new THREE.HemisphereLight(0xfff4e0, 0x5d6b3a, 1.4));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  sun.position.set(4, 8, 5);
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(28, w / h, 0.05, 100);

  const shoot = (obj: THREE.Object3D, from: THREE.Vector3, pad = 1.05) => {
    scene.add(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getBoundingSphere(new THREE.Sphere()).radius * pad;
    const dist = r / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2)) * 0.82;
    cam.position.copy(c).addScaledVector(from.clone().normalize(), dist);
    cam.lookAt(c);
    renderer.render(scene, cam);
    scene.remove(obj);
    return renderer.domElement.toDataURL('image/png');
  };

  // Grass pad under each piece so it reads as a board tile.
  const padMat = new THREE.MeshStandardMaterial({ color: 0x86a659, roughness: 0.95 });
  const origin = cellCenter(ch, 0, 0);
  for (const t of types) {
    const s = SHAPE[t];
    const g = new THREE.Group();
    g.add(buildTileMesh(ch, { x: 0, y: 0, type: t, rot: 0, inDir: 1, outDir: s.out, hIn: s.hIn, hOut: s.hOut, speedIn: 2, speedOut: 2 }));
    const pad = new THREE.Mesh(new THREE.BoxGeometry(TILE * 0.98, 0.06, TILE * 0.98), padMat);
    pad.position.set(origin.x, -0.03, origin.z);
    g.add(pad);
    thumbs[t] = shoot(g, new THREE.Vector3(0.9, 0.95, 1.25));
  }
  // A lead car with today's first rider.
  const rider = ch.riders[0];
  if (rider) {
    const train = new Train([rider]);
    const car = train.cars[0]!.root;
    car.rotation.y = -Math.PI / 2.6;
    thumbs.car = shoot(car, new THREE.Vector3(0.4, 0.55, 1), 0.95);
  }

  pmrem.dispose();
  env.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  cache = { id: ch.id, thumbs };
  return thumbs;
}

export type BlockKind = '.' | '~' | '=' | '^' | '#' | 't';
let blockCache: { biome: string; thumbs: Partial<Record<BlockKind, string>> } | null = null;

/** Little 3D blocks of each terrain kind, made from the game's own textures and models. */
export function renderBlocks(biome: 'park' | 'canyon' = 'park', size = 96): Partial<Record<BlockKind, string>> {
  if (blockCache && blockCache.biome === biome) return blockCache.thumbs;
  const out: Partial<Record<BlockKind, string>> = {};
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return out;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff6e6, 0x6b7a4a, 1.6));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
  sun.position.set(3, 6, 4);
  scene.add(sun);
  const cam = new THREE.OrthographicCamera(-1.25, 1.25, 1.25, -1.25, 0.1, 50);
  cam.position.set(4, 4.2, 4);
  cam.lookAt(0, 0.15, 0);

  const canyon = biome === 'canyon';
  const top = new THREE.MeshStandardMaterial({ color: canyon ? 0xd9a96e : 0x8db35e, roughness: 0.95 });
  const side = new THREE.MeshStandardMaterial({ color: canyon ? 0xb5774a : 0x8a6a48, roughness: 1 });
  const W = 1.5;
  const block = (topMat: THREE.Material = top) => {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(W, 0.42, W), [side, side, topMat, side, side, side]);
    b.position.y = -0.21;
    g.add(b);
    return g;
  };
  const water = new THREE.MeshStandardMaterial({ color: 0x3f93a6, roughness: 0.25, metalness: 0.1 });
  const shoot = (g: THREE.Object3D) => {
    scene.add(g);
    renderer.render(scene, cam);
    scene.remove(g);
    return renderer.domElement.toDataURL('image/png');
  };

  out['.'] = shoot(block());
  out['~'] = shoot(block(water));
  {
    const g = block(water);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, 0.1, W * 1.02), new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.85 }));
    deck.position.y = 0.06;
    g.add(deck);
    out['='] = shoot(g);
  }
  {
    const g = block();
    const mound = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), top);
    mound.scale.set(1.05, 0.75, 1.05);
    g.add(mound);
    out['^'] = shoot(g);
  }
  {
    const g = block();
    const rock = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: canyon ? 0xc9825a : 0xbdb6a8, roughness: 0.95, flatShading: true });
    const spots: [number, number, number][] = [[-0.25, -0.15, 0.36], [0.28, 0.12, 0.3], [-0.05, 0.35, 0.24], [0.3, -0.35, 0.2]];
    spots.forEach(([x, z, s], i) => {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rock);
      m.position.set(x, s * 0.45, z);
      m.rotation.set(i, i * 2, i * 0.5);
      m.scale.y = 0.75;
      g.add(m);
    });
    out['#'] = shoot(g);
  }
  {
    const g = block();
    if (canyon) {
      const c = new THREE.Mesh(cactus(7), new THREE.MeshStandardMaterial({ color: 0x5f8f4e, roughness: 0.8 }));
      c.scale.setScalar(0.9);
      g.add(c);
    } else {
      const t = new THREE.Mesh(trunk(), new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.95 }));
      t.scale.set(0.6, 0.7, 0.6);
      const crown = new THREE.Mesh(leafyCrown(3, 2), new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x7fae4f, roughness: 0.9 }));
      crown.position.y = 0.62;
      crown.scale.setScalar(0.62);
      g.add(t, crown);
    }
    out.t = shoot(g);
  }
  renderer.dispose();
  renderer.forceContextLoss();
  blockCache = { biome, thumbs: out };
  return out;
}

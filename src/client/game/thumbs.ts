// Small still renders of real game models (track pieces, a car with its rider)
// for the help card. Rendered once with a throwaway renderer, then cached.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { BuildPiece, Challenge, Dir, PieceType } from '../../shared/core/types';
import { buildTileMesh, cellCenter, TILE } from './track';
import { Train } from './train';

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

// 3D controller: renderer, cameras, track meshes, markers, picking and the ride.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { Challenge, Evaluation, Route, TileTrace } from '../../shared/core/types';
import { cellKind } from '../../shared/core/engine';
import { PIECES } from '../../shared/core/pieces';
import { World, type Quality } from './world';
import { PIECE_COLORS, TILE, HILL, TrainPath, buildTileMesh, cellCenter, displayTiles, ghostMaterial, LEVEL, BASE } from './track';
import { badgeTexture } from './textures';
import { Train, CAR_GAP } from './train';
import { PHYS, RideSim, type Failure, type RideEvent } from './physics';

export type MarkerState = {
  hover?: { x: number; y: number } | null;
  selected?: { x: number; y: number } | null;
  error?: { x: number; y: number } | null;
  hints?: { x: number; y: number; strong?: boolean }[];
  highlights?: { x: number; y: number; good: boolean }[];
};

export type RideCallbacks = {
  onTile: (i: number) => void;
  onEnd: (failure: Failure | null) => void;
  onLift?: () => void;
  onEvent?: (e: RideEvent) => void;
};

export type RideOptions = {
  /** False for a crash test on a partial track. */
  closed?: boolean;
  /** Slow motion around this sim time (s), for the "what went wrong" replay. */
  slowAt?: number;
};

const sig = (t: TileTrace) => `${t.x},${t.y},${t.type},${t.inDir},${t.outDir},${t.hIn},${t.hOut}`;

export function detectQuality(): Quality {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const touch = matchMedia('(pointer: coarse)').matches;
  const cores = nav.hardwareConcurrency ?? 4;
  const mem = nav.deviceMemory ?? 4;
  if (touch && (cores <= 4 || mem <= 3)) return 'low';
  if (touch) return 'medium';
  return cores >= 8 ? 'high' : 'medium';
}

export class GameScene {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  ortho: THREE.OrthographicCamera;
  persp: THREE.PerspectiveCamera;
  controls: OrbitControls;
  world: World;
  private trackGroup = new THREE.Group();
  private badgeGroup = new THREE.Group();
  private tileMeshes = new Map<string, THREE.Group>();
  private badges = new Map<string, THREE.Mesh>();
  private badgeTex = new Map<string, THREE.Texture>();
  private drops: { obj: THREE.Object3D; t0: number }[] = [];
  private ghost: THREE.Group | null = null;
  private markerGroup = new THREE.Group();
  private markers: { mesh: THREE.Mesh; pulse: number }[] = [];
  private markerPool: THREE.Mesh[] = [];
  private clock = new THREE.Clock();
  private raycaster = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private viewSize = 12;
  private camMode: 'build' | 'ride-park' | 'ride-train' = 'build';
  private fpsSamples: number[] = [];
  quality: Quality;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;

  // Ride state
  private path: TrainPath | null = null;
  train: Train | null = null;
  private ride: {
    tiles: TileTrace[];
    sim: RideSim;
    s: number;
    end: number;
    lastTile: number;
    cb: RideCallbacks;
    clackT: number;
    t: number;
    done: boolean;
    slowAt: number | undefined;
    shake: number;
    crashCam: THREE.Vector3 | null;
    hold: number;
  } | null = null;
  rideView: 'park' | 'train' = 'train';
  onFrame: (() => void) | null = null;

  constructor(private container: HTMLElement, private ch: Challenge, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.className = 'scene-canvas';

    this.ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
    this.persp = new THREE.PerspectiveCamera(62, 1, 0.05, 200);
    this.world = new World(ch, quality, this.scene);
    // Soft studio IBL: gives steel, chrome and paint something to reflect.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(room, 0.04).texture;
    this.scene.environmentIntensity = this.world.envIntensity;
    room.dispose();
    pmrem.dispose();
    // Bloom on authored emissives (lamps, headlights) — desktop tier only.
    if (quality === 'high') {
      this.composer = new EffectComposer(this.renderer);
      this.renderPass = new RenderPass(this.scene, this.ortho);
      this.composer.addPass(this.renderPass);
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.4, 1.35));
      this.composer.addPass(new OutputPass());
    }
    this.renderer.toneMappingExposure = this.world.exposure;

    this.scene.add(this.trackGroup, this.badgeGroup, this.markerGroup);

    this.controls = new OrbitControls(this.ortho, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minPolarAngle = 0.3;
    this.controls.maxPolarAngle = 1.12;
    this.controls.minZoom = 0.75;
    this.controls.maxZoom = 2.6;
    this.controls.screenSpacePanning = false;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.controls.addEventListener('change', () => this.clampTarget());
    this.resetView(true);

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(container);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private clampTarget() {
    const t = this.controls.target;
    const hw = this.world.halfW + 1;
    const hh = this.world.halfH + 1;
    t.x = THREE.MathUtils.clamp(t.x, -hw, hw);
    t.z = THREE.MathUtils.clamp(t.z, -hh, hh);
    t.y = 0;
  }

  private get portrait() {
    return this.container.clientWidth / Math.max(1, this.container.clientHeight) < 0.8;
  }

  resetView(instant = false) {
    const target = new THREE.Vector3(0, 0, 0.6);
    // Portrait screens look along the board's long axis so it fills the width.
    const pos = (this.portrait ? new THREE.Vector3(-19, 15, -4.5) : new THREE.Vector3(-4.5, 15, 19)).add(target);
    if (instant) {
      this.ortho.position.copy(pos);
      this.controls.target.copy(target);
      this.ortho.zoom = 1;
    } else {
      this.tweenCam(pos, target, 1);
    }
    this.ortho.updateProjectionMatrix();
    this.controls.update();
  }

  private tween: { from: THREE.Vector3; to: THREE.Vector3; tf: THREE.Vector3; tt: THREE.Vector3; zf: number; zt: number; t: number } | null = null;
  private tweenCam(pos: THREE.Vector3, target: THREE.Vector3, zoom: number) {
    this.tween = { from: this.ortho.position.clone(), to: pos, tf: this.controls.target.clone(), tt: target, zf: this.ortho.zoom, zt: zoom, t: 0 };
  }

  focusCell(x: number, y: number) {
    const c = cellCenter(this.ch, x, y);
    const offset = this.ortho.position.clone().sub(this.controls.target);
    this.tweenCam(c.clone().add(offset), c, Math.max(this.ortho.zoom, 1.25));
  }

  private insets = { top: 56, right: 0, bottom: 0, left: 0 };
  private wasPortrait: boolean | null = null;
  /** Screen space covered by UI; the board is framed in what's left. */
  setInsets(i: { top: number; right: number; bottom: number; left: number }) {
    this.insets = i;
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
    const aspect = w / h;
    const ins = this.insets;
    const availW = Math.max(120, w - ins.left - ins.right);
    const availH = Math.max(120, h - ins.top - ins.bottom);
    // Projected board size for the default tilt (~38° elevation, slight yaw).
    const W = this.ch.terrain.width * TILE;
    const H = this.ch.terrain.height * TILE;
    const portrait = this.portrait;
    const gw = portrait ? H * 0.97 + W * 0.22 + 2.0 : W * 0.97 + H * 0.22 + 2.0;
    const gh = (portrait ? W : H) * 0.62 + 3.2;
    if (portrait !== this.wasPortrait) {
      this.wasPortrait = portrait;
      queueMicrotask(() => this.resetView(true));
    }
    this.viewSize = Math.max(gh / (availH / h), gw / aspect / (availW / w)) * 0.5 * 1.04;
    this.ortho.left = -this.viewSize * aspect;
    this.ortho.right = this.viewSize * aspect;
    this.ortho.top = this.viewSize;
    this.ortho.bottom = -this.viewSize;
    this.ortho.setViewOffset(w, h, (ins.right - ins.left) / 2, (ins.bottom - ins.top) / 2, w, h);
    this.ortho.updateProjectionMatrix();
    this.persp.aspect = aspect;
    this.persp.updateProjectionMatrix();
  }

  /** Sync meshes with the route. Unchanged tiles are reused. */
  setRoute(route: Route, ev: Evaluation, animateNew = true) {
    const tiles = displayTiles(this.ch, route, ev);
    const want = new Map(tiles.map((t) => [sig(t), t]));
    for (const [k, g] of this.tileMeshes) {
      if (!want.has(k)) {
        this.trackGroup.remove(g);
        g.traverse((o) => {
          if (o instanceof THREE.Mesh) o.geometry.dispose();
        });
        this.tileMeshes.delete(k);
      }
    }
    const now = performance.now();
    for (const [k, t] of want) {
      if (this.tileMeshes.has(k)) continue;
      const g = buildTileMesh(this.ch, t);
      this.trackGroup.add(g);
      this.tileMeshes.set(k, g);
      if (animateNew && t.type !== 'station') {
        g.position.y = 0.45;
        this.drops.push({ obj: g, t0: now });
      }
    }
    // Floor badges (build mode legibility).
    const wantB = new Map(tiles.filter((t) => t.type !== 'station').map((t) => [`${t.x},${t.y},${t.type}`, t]));
    for (const [k, m] of this.badges) {
      if (!wantB.has(k)) {
        this.badgeGroup.remove(m);
        m.geometry.dispose();
        this.badges.delete(k);
      }
    }
    for (const [k, t] of wantB) {
      if (this.badges.has(k)) continue;
      let tex = this.badgeTex.get(t.type);
      if (!tex) {
        tex = badgeTexture(PIECES[t.type].letter, PIECE_COLORS[t.type]);
        this.badgeTex.set(t.type, tex);
      }
      const m = new THREE.Mesh(new THREE.PlaneGeometry(TILE * 0.42, TILE * 0.42).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      const c = cellCenter(this.ch, t.x, t.y);
      const gy = cellKind(this.ch, t.x, t.y) === 'hill' ? HILL : cellKind(this.ch, t.x, t.y) === 'bridge' ? 0.09 : 0;
      m.position.set(c.x - TILE * 0.27, gy + 0.05, c.z + TILE * 0.27);
      m.renderOrder = 2;
      this.badgeGroup.add(m);
      this.badges.set(k, m);
    }
    // Ensure a station tile mesh exists even with an empty route.
    void BASE;
  }

  setGhost(t: TileTrace | null, state: 'ok' | 'warn' | 'bad' = 'ok') {
    if (this.ghost) {
      this.scene.remove(this.ghost);
      this.ghost.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      this.ghost = null;
    }
    if (!t) return;
    const color = state === 'ok' ? 0x5fd18a : state === 'warn' ? 0xf2b33d : 0xe8564a;
    this.ghost = buildTileMesh(this.ch, t, ghostMaterial(color));
    this.scene.add(this.ghost);
  }

  setBuildMode(on: boolean) {
    this.world.gridOverlay.visible = on;
    this.badgeGroup.visible = on;
    this.markerGroup.visible = on;
    if (this.ghost) this.ghost.visible = on;
    this.world.group.traverse((o) => {
      if (o.userData.vista) o.visible = on;
    });
  }

  private ring(color: number, opacity: number, fill = false): THREE.Mesh {
    const m = this.markerPool.pop();
    const a = TILE / 2 - 0.06;
    const geo = fill ? new THREE.PlaneGeometry(a * 2, a * 2).rotateX(-Math.PI / 2) : new THREE.RingGeometry(a * Math.SQRT2 - 0.1, a * Math.SQRT2, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2);
    if (m) {
      m.geometry.dispose();
      m.geometry = geo;
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.setHex(color);
      mat.opacity = opacity;
      return m;
    }
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: false }));
    mesh.renderOrder = 3;
    return mesh;
  }

  setMarkers(s: MarkerState) {
    for (const m of this.markers) {
      this.markerGroup.remove(m.mesh);
      this.markerPool.push(m.mesh);
    }
    this.markers = [];
    const put = (x: number, y: number, color: number, opacity: number, pulse: number, fill = false) => {
      const mesh = this.ring(color, opacity, fill);
      const c = cellCenter(this.ch, x, y);
      const gy = cellKind(this.ch, x, y) === 'hill' ? HILL : 0;
      mesh.position.set(c.x, gy + 0.06, c.z);
      mesh.userData.baseOpacity = opacity;
      this.markerGroup.add(mesh);
      this.markers.push({ mesh, pulse });
    };
    for (const h of s.hints ?? []) put(h.x, h.y, 0xf2b33d, h.strong ? 0.42 : 0.22, h.strong ? 1 : 0.5, true);
    for (const h of s.highlights ?? []) put(h.x, h.y, h.good ? 0x3fbf8f : 0xe8564a, 0.9, 1);
    if (s.hover) put(s.hover.x, s.hover.y, 0xffffff, 0.55, 0);
    if (s.selected) put(s.selected.x, s.selected.y, 0xffffff, 1, 0.6);
    if (s.error) put(s.error.x, s.error.y, 0xe8564a, 1, 1.4);
  }

  pickCell(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.ortho);
    const hit = new THREE.Vector3();
    // Try hill height first so raised cells pick naturally.
    for (const h of [HILL, 0]) {
      this.plane.constant = -h;
      if (!this.raycaster.ray.intersectPlane(this.plane, hit)) continue;
      const x = Math.round(hit.x / TILE + (this.ch.terrain.width - 1) / 2);
      const y = Math.round(hit.z / TILE + (this.ch.terrain.height - 1) / 2);
      if (x < 0 || y < 0 || x >= this.ch.terrain.width || y >= this.ch.terrain.height) {
        if (h === 0) return null;
        continue;
      }
      if (h === HILL && cellKind(this.ch, x, y) !== 'hill') continue;
      return { x, y };
    }
    return null;
  }

  /** Screen position (CSS px, relative to container) of a world point. */
  toScreen(v: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const cam = this.camMode === 'ride-train' ? this.persp : this.ortho;
    const p = v.clone().project(cam);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, visible: p.z < 1 && p.z > -1 };
  }

  // ---------- Ride ----------
  startRide(tiles: TileTrace[], riders: Challenge['riders'], cb: RideCallbacks, view: 'park' | 'train', opts: RideOptions = {}) {
    this.stopRide();
    this.path = new TrainPath(this.ch, tiles);
    this.train = new Train(riders);
    this.scene.add(this.train.group);
    const start = TILE * 0.78;
    const closed = opts.closed ?? true;
    const sim = new RideSim(this.path, tiles.map((t) => t.type), { closed, start, ground: (x, z) => this.groundAt(x, z) });
    this.ride = { tiles, sim, s: start, end: this.path.length + start, lastTile: -1, cb, clackT: 0, t: 0, done: false, slowAt: opts.slowAt, shake: 0, crashCam: null, hold: 0 };
    this.rideView = view;
    this.camMode = view === 'train' ? 'ride-train' : 'ride-park';
    this.controls.enabled = view === 'park';
    this.setBuildMode(false);
    this.train.place(this.path, start, 0, 0);
    if (view === 'train') this.placeChase(true);
  }

  /** Ground height and water under a world position, for crashed cars. */
  private groundAt(x: number, z: number): { y: number; water: boolean } {
    const gx = Math.round(x / TILE + (this.ch.terrain.width - 1) / 2);
    const gy = Math.round(z / TILE + (this.ch.terrain.height - 1) / 2);
    const k = cellKind(this.ch, gx, gy);
    if (k === 'hill') return { y: HILL, water: false };
    if (k === 'water') return { y: -0.12, water: true };
    return { y: 0, water: false };
  }

  setRideView(v: 'park' | 'train') {
    this.rideView = v;
    if (!this.ride) return;
    this.camMode = v === 'train' ? 'ride-train' : 'ride-park';
    this.controls.enabled = v === 'park';
    if (v === 'train') this.placeChase(true);
  }

  /** Jump to the end of the ride (skip): finish the simulation at once. */
  skipRide() {
    if (!this.ride || this.ride.done) return;
    const r = this.ride;
    let guard = 0;
    while (!r.sim.done && guard++ < 120 * 120) r.sim.step();
    const last = r.sim.failure ? Math.min(r.tiles.length - 1, r.sim.failure.tile) : r.tiles.length - 1;
    for (let i = r.lastTile + 1; i <= last; i++) r.cb.onTile(i);
    r.lastTile = last;
    this.syncTrain();
    this.finishRide();
  }

  private finishRide() {
    if (!this.ride || this.ride.done) return;
    this.ride.done = true;
    const cb = this.ride.cb;
    if (!this.ride.sim.failure) {
      this.camMode = 'ride-park';
      this.controls.enabled = true;
    }
    cb.onEnd(this.ride.sim.failure);
  }

  /** Live readouts for the HUD: speed (m/s), rider G, airtime. */
  get telemetry() {
    const sim = this.ride?.sim;
    if (!sim) return null;
    return { v: Math.abs(sim.v), g: sim.g, airtime: sim.airtime, phase: sim.phase, failure: sim.failure, top: sim.topSpeed, peakUp: sim.peakUp, minUp: sim.minUp };
  }

  stopRide() {
    if (this.train) {
      this.scene.remove(this.train.group);
      this.train = null;
    }
    this.ride = null;
    this.path = null;
    this.camMode = 'build';
    this.controls.enabled = true;
  }

  get riding() {
    return !!this.ride && !this.ride.done;
  }

  /** Rumble level 0..5 from the simulated speed. */
  get rideSpeed() {
    if (!this.ride) return 0;
    return Math.min(5, Math.abs(this.ride.sim.v) / 4);
  }

  private chaseLift = 1.15;
  private chaseTmp = { pos: new THREE.Vector3(), tan: new THREE.Vector3(), up: new THREE.Vector3() };
  private placeChase(instant = false) {
    if (!this.path || !this.ride) return;
    const r = this.ride;
    if (r.sim.phase === 'flight' || (r.sim.failure && r.sim.failure.kind !== 'rollback')) {
      // Hold the camera where it was and watch the wreck.
      if (!r.crashCam) r.crashCam = this.persp.position.clone().add(new THREE.Vector3(0, 0.9, 0));
      const c = new THREE.Vector3();
      for (const car of this.train?.cars ?? []) c.add(car.root.position);
      c.divideScalar(Math.max(1, this.train?.cars.length ?? 1));
      this.persp.position.lerp(r.crashCam, 0.06);
      if (r.shake > 0) this.persp.position.add(new THREE.Vector3((Math.random() - 0.5) * r.shake, (Math.random() - 0.5) * r.shake, 0));
      this.persp.up.lerp(new THREE.Vector3(0, 1, 0), 0.1).normalize();
      this.persp.lookAt(c);
      return;
    }
    const s = r.s;
    this.path.sample(s - CAR_GAP * 2 - 1.5, this.chaseTmp);
    const back = this.chaseTmp.pos.clone();
    const upB = this.chaseTmp.up.clone();
    this.path.sample(s + 1.8, this.chaseTmp);
    const ahead = this.chaseTmp.pos.clone();
    const upA = this.chaseTmp.up.clone();
    const up = upB.lerp(upA, 0.5).normalize();
    // Stay low inside loops so the camera doesn't cut through the track.
    const inLoop = r.tiles[this.path.tileAt(s - CAR_GAP * 2 - 1.5)]?.type === 'loop' || r.tiles[this.path.tileAt(s)]?.type === 'loop';
    this.chaseLift += ((inLoop ? 0.55 : 1.15) - this.chaseLift) * (instant ? 1 : 0.08);
    const desired = back.clone().addScaledVector(up, this.chaseLift);
    const k = instant ? 1 : 0.18;
    this.persp.position.lerp(desired, k);
    if (r.shake > 0) this.persp.position.add(new THREE.Vector3((Math.random() - 0.5) * r.shake, (Math.random() - 0.5) * r.shake, (Math.random() - 0.5) * r.shake));
    this.persp.up.lerp(up, instant ? 1 : 0.12).normalize();
    this.persp.lookAt(ahead.addScaledVector(up, 0.1));
  }

  /** Put the train where the simulation says it is. */
  private syncTrain() {
    const r = this.ride;
    if (!r || !this.path || !this.train) return;
    if (r.sim.bodies.length) this.train.placeBodies(r.sim.bodies);
    else {
      r.s = r.sim.sWorld;
      this.train.place(this.path, r.s, r.t, (Math.abs(r.sim.v) / PHYS.SCALE) * 2);
    }
  }

  private stepRide(dt: number) {
    const r = this.ride;
    if (!r || r.done || !this.path || !this.train) return;
    // Slow motion around the failure in a "what went wrong" replay.
    let scale = 1;
    if (r.slowAt !== undefined && r.sim.t > r.slowAt - 1.2 && r.sim.t < r.slowAt + 2.5) scale = 0.3;
    r.t += dt * scale;
    const events = r.sim.advance(dt * scale);
    r.shake = Math.max(0, r.shake - dt * 0.6);
    for (const e of events) {
      if (e.type === 'derail' || e.type === 'buffer') r.shake = 0.12;
      if (e.type === 'impact') r.shake = Math.max(r.shake, 0.07);
      r.cb.onEvent?.(e);
    }
    this.syncTrain();
    if (r.sim.phase === 'track') {
      const ti = this.path.tileAt(r.s);
      const tile = r.tiles[ti];
      if (r.s < r.end - TILE * 0.5 && ti > r.lastTile) {
        for (let i = r.lastTile + 1; i <= ti; i++) r.cb.onTile(i);
        r.lastTile = ti;
      }
      if (tile?.type === 'lift' && r.sim.v > 0.5) {
        r.clackT -= dt;
        if (r.clackT <= 0) {
          r.cb.onLift?.();
          r.clackT = 0.14;
        }
      }
    }
    if (r.sim.done) {
      // Let the wreck sink in before the report covers it.
      r.hold += dt;
      if (!r.sim.failure || r.hold > 1.6) this.finishRide();
    }
  }

  private frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    this.world.update(t);
    if (this.tween) {
      this.tween.t = Math.min(1, this.tween.t + dt * 2.2);
      const e = 1 - Math.pow(1 - this.tween.t, 3);
      this.ortho.position.lerpVectors(this.tween.from, this.tween.to, e);
      this.controls.target.lerpVectors(this.tween.tf, this.tween.tt, e);
      this.ortho.zoom = THREE.MathUtils.lerp(this.tween.zf, this.tween.zt, e);
      this.ortho.updateProjectionMatrix();
      if (this.tween.t >= 1) this.tween = null;
    }
    const now = performance.now();
    this.drops = this.drops.filter((d) => {
      const u = Math.min(1, (now - d.t0) / 260);
      const e = 1 - Math.pow(1 - u, 3);
      d.obj.position.y = 0.45 * (1 - e) - Math.sin(u * Math.PI) * 0.03;
      if (u >= 1) d.obj.position.y = 0;
      return u < 1;
    });
    for (const m of this.markers) {
      if (!m.pulse) continue;
      const mat = m.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (m.mesh.userData.baseOpacity as number) * (0.6 + 0.4 * Math.sin(t * 4 * m.pulse));
    }
    this.stepRide(dt);
    if (this.camMode === 'ride-train') this.placeChase();
    if (this.controls.enabled) this.controls.update();
    const cam = this.camMode === 'ride-train' ? this.persp : this.ortho;
    if (this.composer && this.renderPass) {
      this.renderPass.camera = cam;
      this.composer.render(dt);
    } else this.renderer.render(this.scene, cam);
    this.onFrame?.();
    this.adapt(dt);
  }

  /** Drop to a cheaper tier if the first seconds run slowly. */
  private adapt(dt: number) {
    if (this.fpsSamples.length > 150) return;
    this.fpsSamples.push(dt);
    if (this.fpsSamples.length === 150) {
      const avg = this.fpsSamples.slice(30).reduce((a, b) => a + b, 0) / 120;
      if (avg > 1 / 32 && this.quality !== 'low') {
        this.quality = 'low';
        this.composer?.dispose();
        this.composer = null;
        this.renderer.setPixelRatio(1);
        this.renderer.shadowMap.enabled = false;
        this.world.sun.castShadow = false;
      }
    }
  }

  /** Camera framing for a cell's height (used by results highlights). */
  heightAt(t: TileTrace) {
    return BASE + LEVEL * Math.max(t.hIn, t.hOut);
  }
}

// The hero environment: a miniature riverside park, built procedurally.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Challenge } from '../../shared/core/types';
import { cellKind, isHazard } from '../../shared/core/engine';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { TILE, HILL, cellCenter, BASE } from './track';
import { cactus, conifer, desertShrub, grassBladeTexture, leafyCrown, rng, trunk, tuftGeometry } from './nature';
import { buildHazards, paintHazardCell } from './hazards';
import { grassTexture, glowTexture, skyTexture, stoneTexture, stripeTexture, woodTexture } from './textures';

export type Quality = 'low' | 'medium' | 'high';

type MoodPreset = {
  sky: [string, string, string];
  fog: string;
  sun: number;
  sunI: number;
  sunPos: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  water: [string, string];
  lamps: boolean;
  exposure: number;
};

const MOODS: Record<Challenge['mood'], MoodPreset> = {
  day: { sky: ['#6ea6d6', '#cfe3ee', '#eef1e6'], fog: '#dfe9e6', sun: 0xfff4e0, sunI: 2.6, sunPos: [14, 22, 10], hemiSky: 0xcfe6ff, hemiGround: 0x5d6b3a, hemiI: 1.1, water: ['#1f6f78', '#5fb3a9'], lamps: false, exposure: 1.0 },
  golden: { sky: ['#6b8fb5', '#f0c690', '#f7e3c4'], fog: '#efd9b8', sun: 0xffd29a, sunI: 2.8, sunPos: [-16, 13, 9], hemiSky: 0xffe2b8, hemiGround: 0x4f5a30, hemiI: 1.0, water: ['#1d5e66', '#6fb0a0'], lamps: true, exposure: 1.0 },
  sunset: { sky: ['#3b4b78', '#e5895c', '#f5c27c'], fog: '#e8a878', sun: 0xff9a5c, sunI: 2.5, sunPos: [-18, 8, 6], hemiSky: 0xffb08a, hemiGround: 0x3d3a2a, hemiI: 0.9, water: ['#24485e', '#c98a6a'], lamps: true, exposure: 1.05 },
  festival: { sky: ['#5f9fd4', '#d8e8ee', '#f4efe2'], fog: '#e7ece4', sun: 0xfff0d8, sunI: 2.7, sunPos: [12, 20, -8], hemiSky: 0xd8ecff, hemiGround: 0x5a6a38, hemiI: 1.1, water: ['#1e6a77', '#62b7ab'], lamps: false, exposure: 1.0 },
  night: { sky: ['#070f24', '#1a2b4c', '#2c4166'], fog: '#1c2a44', sun: 0x9db4ff, sunI: 0.7, sunPos: [10, 18, -12], hemiSky: 0x5370a8, hemiGround: 0x1a1f22, hemiI: 0.55, water: ['#0d2236', '#2f5876'], lamps: true, exposure: 1.15 },
};

export class World {
  group = new THREE.Group();
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  ground!: THREE.Mesh;
  gridOverlay!: THREE.Mesh;
  private water: THREE.ShaderMaterial[] = [];
  private spinners: { obj: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[] = [];
  private flickers: THREE.Sprite[] = [];
  private clouds: THREE.Mesh[] = [];
  mood: MoodPreset;
  /** World-space bounds of the build grid. */
  halfW: number;
  halfH: number;
  private canyon: boolean;
  private hazardAnim: (t: number) => void = () => {};

  constructor(private ch: Challenge, private quality: Quality, scene: THREE.Scene) {
    this.canyon = ch.biome === 'canyon';
    // Canyon days: warmer, dustier sky and haze over the same lighting preset.
    this.mood = this.canyon ? { ...MOODS[ch.mood], sky: ['#5a8cc2', '#e6b98c', '#f4d6ae'], fog: '#e3bf94', hemiGround: 0x8a5a3a } : MOODS[ch.mood];
    this.halfW = (ch.terrain.width * TILE) / 2;
    this.halfH = (ch.terrain.height * TILE) / 2;
    const m = this.mood;

    scene.background = skyTexture(m.sky[0], m.sky[1], m.sky[2]);
    scene.fog = new THREE.Fog(m.fog, 38, 95);

    this.hemi = new THREE.HemisphereLight(m.hemiSky, m.hemiGround, m.hemiI);
    this.group.add(this.hemi);
    this.sun = new THREE.DirectionalLight(m.sun, m.sunI);
    this.sun.position.set(...m.sunPos);
    if (quality !== 'low') {
      this.sun.castShadow = true;
      const s = quality === 'high' ? 2048 : 1024;
      this.sun.shadow.mapSize.set(s, s);
      const cam = this.sun.shadow.camera;
      cam.left = -16;
      cam.right = 16;
      cam.top = 16;
      cam.bottom = -16;
      cam.near = 1;
      cam.far = 70;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.03;
    }
    this.group.add(this.sun);
    this.group.add(this.sun.target);

    this.buildGround();
    this.buildWater();
    this.buildGridOverlay();
    this.buildTrees();
    this.buildRocksAndBridges();
    this.hazardAnim = buildHazards(ch, this.group, new THREE.MeshStandardMaterial({ map: stoneTexture(), color: this.canyon ? 0xc9825a : 0xbdb6a8, roughness: 0.95, flatShading: true }));
    this.buildStation();
    this.buildVistas();
    this.buildDecor();
    this.buildClouds();
    scene.add(this.group);
  }

  get exposure() {
    return this.mood.exposure;
  }

  /** Strength of the studio environment light for this mood. */
  get envIntensity() {
    return this.ch.mood === 'night' ? 0.06 : this.ch.mood === 'sunset' ? 0.1 : 0.14;
  }

  /** Rectangles (world XZ) covered by river, extended past the grid edges. */
  private riverRects(): { x0: number; x1: number; z0: number; z1: number }[] {
    return this.kindRects(['water', 'bridge']);
  }

  /** Horizontal runs of the given cell kinds, extended past the grid edges. */
  private kindRects(kinds: string[]): { x0: number; x1: number; z0: number; z1: number }[] {
    const ch = this.ch;
    const rects: { x0: number; x1: number; z0: number; z1: number }[] = [];
    for (let y = 0; y < ch.terrain.height; y++) {
      let x = 0;
      while (x < ch.terrain.width) {
        const k = cellKind(ch, x, y);
        if (kinds.includes(k ?? '')) {
          let e = x;
          while (e + 1 < ch.terrain.width && kinds.includes(cellKind(ch, e + 1, y) ?? '')) e++;
          const a = cellCenter(ch, x, y);
          const b = cellCenter(ch, e, y);
          rects.push({
            x0: x === 0 ? -80 : a.x - TILE / 2,
            x1: e === ch.terrain.width - 1 ? 80 : b.x + TILE / 2,
            z0: a.z - TILE / 2,
            z1: a.z + TILE / 2,
          });
          x = e + 1;
        } else x++;
      }
    }
    return rects;
  }

  private buildGround() {
    const size = 90;
    const seg = this.quality === 'low' ? 140 : 220;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const rects = this.riverRects();
    const hills: THREE.Vector3[] = [];
    for (let y = 0; y < this.ch.terrain.height; y++)
      for (let x = 0; x < this.ch.terrain.width; x++) if (cellKind(this.ch, x, y) === 'hill') hills.push(cellCenter(this.ch, x, y));
    const gorges = this.kindRects(['chasm']);
    const canyon = this.canyon;
    const rockA = new THREE.Color('#b8693f');
    const rockB = new THREE.Color('#e0a46e');
    const dust = new THREE.Color('#e3b783');
    const sand = new THREE.Color('#c9b48a');
    const mud = new THREE.Color('#6d5a3e');
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      let dRiver = Infinity;
      for (const r of rects) {
        const dx = Math.max(r.x0 - x, 0, x - r.x1);
        const dz = Math.max(r.z0 - z, 0, z - r.z1);
        const inside = x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
        const d = inside ? -Math.min(x - r.x0, r.x1 - x, z - r.z0, r.z1 - z) : Math.hypot(dx, dz);
        dRiver = Math.min(dRiver, d);
      }
      let h = 0;
      // Riverbed and soft banks.
      if (dRiver < 0.5) {
        const t = THREE.MathUtils.smoothstep(dRiver, -0.9, 0.5);
        h = THREE.MathUtils.lerp(-0.75, 0, t);
      }
      // Picnic hills.
      for (const hc of hills) {
        const d = Math.hypot(x - hc.x, z - hc.z);
        h = Math.max(h, HILL * (1 - THREE.MathUtils.smoothstep(d, 0.7, 1.9)));
      }
      // Gorges: steep-walled drops.
      let dGorge = Infinity;
      for (const r of gorges) {
        const dx = Math.max(r.x0 - x, 0, x - r.x1);
        const dz = Math.max(r.z0 - z, 0, z - r.z1);
        const inside = x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
        dGorge = Math.min(dGorge, inside ? -Math.min(x - r.x0, r.x1 - x, z - r.z0, r.z1 - z) : Math.hypot(dx, dz));
      }
      if (dGorge < 0.2) h = Math.min(h, THREE.MathUtils.lerp(-3.4, 0, THREE.MathUtils.smoothstep(dGorge, -0.32, 0.2)));
      const far = Math.max(Math.abs(x) - this.halfW - 2, Math.abs(z) - this.halfH - 2, 0);
      if (canyon) {
        // Flat-topped mesas with sheer sides, rising away from the board.
        const n = Math.sin(x * 0.19 + Math.sin(z * 0.11) * 2.3) * Math.cos(z * 0.16 - Math.cos(x * 0.13) * 1.9);
        const mesa = THREE.MathUtils.smoothstep(n, 0.12, 0.2) * (3.5 + 2.5 * Math.sin(x * 0.07 + z * 0.05));
        if (far > 1.5 && dRiver > 1.5 && dGorge > 0.6) h += mesa * THREE.MathUtils.smoothstep(far, 1.5, 6) + Math.min(far * 0.05, 1);
      } else if (far > 0 && dRiver > 1) {
        // Gentle rolling land far from the build area.
        h += Math.min(far * 0.06, 1.8) * (0.6 + 0.4 * Math.sin(x * 0.21) * Math.cos(z * 0.17));
      }
      pos.setY(i, h);
      if (canyon || h < -0.8) {
        // Layered sandstone: strata by height, dust on flat ground.
        const strata = 0.5 + 0.5 * Math.sin(h * 5.5 + Math.sin(x * 0.4) * 0.6);
        c.copy(rockA).lerp(rockB, strata);
        if (canyon && Math.abs(h) < 0.08) c.copy(dust).multiplyScalar(0.92 + 0.08 * Math.sin(x * 1.3 + z * 0.7));
        if (!canyon && h > -0.8) c.setRGB(0.9, 0.9, 0.86);
        if (h < -0.8) c.multiplyScalar(THREE.MathUtils.lerp(1, 0.45, THREE.MathUtils.smoothstep(-h, 0.8, 3.4)));
      } else if (dRiver < 0.9) c.copy(mud).lerp(sand, THREE.MathUtils.smoothstep(dRiver, -0.4, 0.9));
      else {
        // Soft patches of lusher and drier grass so the lawn isn't one flat sheet.
        const n = Math.sin(x * 0.55 + Math.sin(z * 0.37) * 2.1) * Math.cos(z * 0.62 - Math.cos(x * 0.29) * 1.7);
        const fine = Math.sin(x * 2.3 + z * 1.7) * Math.sin(z * 2.9 - x * 0.8);
        const l = 0.9 + 0.1 * n + 0.03 * fine;
        c.setRGB(l * (0.98 + 0.05 * n), l, l * (0.94 - 0.04 * n));
      }
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map: canyon ? stoneTexture() : grassTexture(), vertexColors: true, roughness: 0.95, color: canyon ? 0xf0e0cc : 0xffffff });
    (mat.map as THREE.Texture).repeat.set(18, 18);
    this.ground = new THREE.Mesh(geo, mat);
    this.ground.receiveShadow = true;
    this.group.add(this.ground);

    // A stone path ring around the build area: frames the puzzle board.
    const pathMat = new THREE.MeshStandardMaterial({ map: woodTexture(), color: 0xb98a5e, roughness: 0.8 });
    (pathMat.map as THREE.Texture).repeat.set(6, 1);
    const capMat = new THREE.MeshStandardMaterial({ color: 0xd6c7a8, roughness: 0.75 });
    const w = this.halfW + 0.45;
    const hh = this.halfH + 0.45;
    const edge = (len: number, x: number, z: number, rot: number) => {
      // A raised timber curb with a pale cap: frames the board like a model base.
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.2, 0.3), pathMat);
      mesh.position.set(x, 0.06, z);
      mesh.rotation.y = rot;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.03, 0.34), capMat);
      cap.position.y = 0.11;
      cap.receiveShadow = true;
      mesh.add(cap);
      // Skip edges that would sit in the river.
      const onRiver = rects.some((r) => x > r.x0 - 0.5 && x < r.x1 + 0.5 && z > r.z0 - 0.2 && z < r.z1 + 0.2);
      if (!onRiver) this.group.add(mesh);
    };
    edge(w * 2 + 0.5, 0, -hh, 0);
    edge(w * 2 + 0.5, 0, hh, 0);
    edge(hh * 2 - 0.5, -w, 0, Math.PI / 2);
    edge(hh * 2 - 0.5, w, 0, Math.PI / 2);
  }

  /**
   * Calm, glassy water with a real planar reflection of the banks, track and
   * sky, broken up by slow ripples. One reflector covers every river cell.
   */
  private buildMirrorWater(): boolean {
    const rects = this.riverRects();
    if (!rects.length) return true;
    const m = this.mood;
    const parts = rects.map((r) => {
      const wdt = r.x1 - r.x0;
      const dep = r.z1 - r.z0 + 0.8;
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      // Reflector plane is local XY with +Z normal; rotated -90° about X, local y maps to world -z.
      const g = new THREE.PlaneGeometry(wdt, dep, 1, 1).translate(cx, -cz, 0);
      const bank = new Float32Array(8);
      for (let i = 0; i < 4; i++) {
        bank[i * 2] = cz - dep / 2;
        bank[i * 2 + 1] = cz + dep / 2;
      }
      g.setAttribute('aBank', new THREE.BufferAttribute(bank, 2));
      return g;
    });
    const geo = mergeGeometries(parts);
    if (!geo) return false;
    const res = this.quality === 'high' ? 1024 : 512;
    const sun = new THREE.Vector3(...m.sunPos).normalize();
    const shader = {
      name: 'MirrorWater',
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color(m.water[0]) },
        uShallow: { value: new THREE.Color(m.water[1]) },
        uSun: { value: sun },
        uSunCol: { value: new THREE.Color(m.sun) },
        uFogColor: { value: new THREE.Color(m.fog) },
        uFogNear: { value: 38 },
        uFogFar: { value: 95 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        attribute vec2 aBank;
        varying vec4 vUvP; varying vec3 vWorld; varying vec2 vBank; varying float vFogDepth;
        void main(){
          vUvP = textureMatrix * vec4(position, 1.0);
          vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; vBank = aBank;
          vec4 mv = viewMatrix * w; vFogDepth = -mv.z; gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float uTime;
        uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSun; uniform vec3 uSunCol;
        uniform vec3 uFogColor; uniform float uFogNear; uniform float uFogFar;
        varying vec4 vUvP; varying vec3 vWorld; varying vec2 vBank; varying float vFogDepth;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*n(p); p*=2.07; a*=0.5; } return s; }
        float surf(vec2 p, float t){
          return fbm(p*2.2 + vec2(t*0.22, t*0.05)) * 0.6 + fbm(p*5.3 - vec2(t*0.31, -t*0.17)) * 0.4;
        }
        void main(){
          vec2 p = vWorld.xz; float t = uTime; float e = 0.02;
          float c0 = surf(p, t);
          vec3 N = normalize(vec3(-(surf(p+vec2(e,0.0),t)-c0)*2.2/e*0.06, 1.0, -(surf(p+vec2(0.0,e),t)-c0)*2.2/e*0.06));
          vec3 V = normalize(cameraPosition - vWorld);
          float edge = min(vWorld.z - vBank.x, vBank.y - vWorld.z);
          float shallow = 1.0 - smoothstep(0.0, 0.8, edge);
          // Rippled reflection: perturb the projective lookup by the surface normal.
          vec4 uv = vUvP; uv.xy += N.xz * 0.035 * uv.w;
          vec3 refl = texture2DProj(tDiffuse, uv).rgb;
          // Schlick-like Fresnel with a floor, so overhead views still mirror the banks.
          float fres = 0.3 + 0.7 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
          vec3 body = mix(uDeep, uShallow, shallow * 0.45 + c0 * 0.1) * 0.85;
          // A true mirror blend: bright sky lifts the water, reflected banks and
          // track darken it, tinted slightly by the water itself.
          vec3 col = mix(body, refl * mix(vec3(1.0), uShallow * 1.6, 0.3) * 0.82, clamp(fres, 0.0, 0.85));
          // Sun specular, tight.
          vec3 R = reflect(-V, N);
          col += uSunCol * pow(max(dot(R, uSun), 0.0), 400.0) * 0.6;
          // A thin lap of foam where the water meets the bank.
          float foam = smoothstep(0.1, 0.0, edge) * (0.4 + 0.45 * n(p * 9.0 + vec2(t * 0.8, 0.0)));
          col = mix(col, vec3(0.92, 0.95, 0.94), clamp(foam, 0.0, 0.7));
          float fogF = smoothstep(uFogNear, uFogFar, vFogDepth);
          gl_FragColor = vec4(mix(col, uFogColor, fogF), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    };
    const mirror = new Reflector(geo, { shader, textureWidth: res, textureHeight: res, clipBias: 0.003, multisample: this.quality === 'high' ? 4 : 0 });
    // Looking down at water you see the upper sky mirrored, not the pale horizon backdrop.
    const zenith = new THREE.Color(m.sky[0]);
    const render = mirror.onBeforeRender;
    mirror.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
      const bg = scene.background;
      scene.background = zenith;
      render.call(this, renderer, scene, camera, geometry, material, group);
      scene.background = bg;
    };
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.y = -0.16;
    this.water.push(mirror.material as THREE.ShaderMaterial);
    this.group.add(mirror);
    return true;
  }

  private buildWater() {
    if (this.quality !== 'low' && this.buildMirrorWater()) return;
    const m = this.mood;
    for (const r of this.riverRects()) {
      const wdt = r.x1 - r.x0;
      const dep = r.z1 - r.z0 + 0.8;
      const geo = new THREE.PlaneGeometry(wdt, dep, 1, 1);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uDeep: { value: new THREE.Color(m.water[0]) },
          uShallow: { value: new THREE.Color(m.water[1]) },
          uSky: { value: new THREE.Color(m.sky[2]) },
          uSize: { value: new THREE.Vector2(wdt, dep) },
          uFogColor: { value: new THREE.Color(m.fog) },
          uFogNear: { value: 38 },
          uFogFar: { value: 95 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv; varying vec3 vWorld; varying float vFogDepth;
          void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz;
            vec4 mv = viewMatrix * w; vFogDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSky; uniform vec2 uSize;
          uniform vec3 uFogColor; uniform float uFogNear; uniform float uFogFar;
          varying vec2 vUv; varying vec3 vWorld; varying float vFogDepth;
          float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
          float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
            return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
          float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
          void main(){
            vec2 p = vWorld.xz;
            float t = uTime;
            // Two normal-ish layers scrolling with the current at different rates.
            float w1 = fbm(p*1.3 + vec2(t*0.55, 0.0));
            float w2 = fbm(p*2.7 + vec2(t*0.9, t*0.13));
            float e = 0.03;
            float dx = fbm((p+vec2(e,0.0))*1.3 + vec2(t*0.55,0.0)) - w1;
            float dz = fbm((p+vec2(0.0,e))*1.3 + vec2(t*0.55,0.0)) - w1;
            vec3 nrm = normalize(vec3(-dx*9.0, 1.0, -dz*9.0));
            vec3 V = normalize(cameraPosition - vWorld);
            float fres = pow(1.0 - max(dot(nrm, V), 0.0), 3.0);
            float edge = min(vUv.y, 1.0 - vUv.y) * uSize.y;
            float shallow = 1.0 - smoothstep(0.0, 0.9, edge);
            vec3 col = mix(uDeep, uShallow, shallow*0.75 + w2*0.2);
            col = mix(col, uSky, clamp(fres*0.85, 0.0, 0.7));
            // Foam along the banks and streaks in the current.
            float foam = smoothstep(0.62, 0.95, fbm(p*3.5 + vec2(t*1.2,0.0))) * (shallow*1.4 + 0.15);
            foam += smoothstep(0.35, 0.0, edge) * (0.5 + 0.5*n(p*6.0 + t));
            col = mix(col, vec3(0.95,0.97,0.96), clamp(foam, 0.0, 0.85));
            // Sun glints
            float g = pow(max(n(p*9.0 + vec2(t*2.0, -t)), 0.0), 18.0);
            col += vec3(1.0,0.95,0.85) * g * 0.8;
            float fogF = smoothstep(uFogNear, uFogFar, vFogDepth);
            gl_FragColor = vec4(mix(col, uFogColor, fogF), 1.0);
            #include <colorspace_fragment>
          }`,
      });
      this.water.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set((r.x0 + r.x1) / 2, -0.16, (r.z0 + r.z1) / 2);
      this.group.add(mesh);
    }
  }

  private buildGridOverlay() {
    const ch = this.ch;
    const px = 64;
    const c = document.createElement('canvas');
    c.width = ch.terrain.width * px;
    c.height = ch.terrain.height * px;
    const g = c.getContext('2d')!;
    for (let y = 0; y < ch.terrain.height; y++) {
      for (let x = 0; x < ch.terrain.width; x++) {
        const k = cellKind(ch, x, y);
        const blocked = k === 'water' || k === 'rock' || k === 'tree';
        // Mowing stripes: alternate columns a touch lighter and darker.
        g.fillStyle = blocked ? 'rgba(20,30,28,0.0)' : x % 2 ? 'rgba(255,250,220,0.03)' : 'rgba(10,40,10,0.07)';
        g.fillRect(x * px, y * px, px, px);
        if (!blocked) {
          g.strokeStyle = 'rgba(255,252,240,0.42)';
          g.lineWidth = 2;
          g.setLineDash([6, 6]);
          g.strokeRect(x * px + 3, y * px + 3, px - 6, px - 6);
          g.setLineDash([]);
        }
        if (isHazard(k)) paintHazardCell(g, k, x, y, px);
        if (k === 'bridge') {
          g.strokeStyle = 'rgba(255,220,140,0.9)';
          g.lineWidth = 3;
          g.strokeRect(x * px + 5, y * px + 5, px - 10, px - 10);
        }
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(ch.terrain.width * TILE, ch.terrain.height * TILE);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.gridOverlay = new THREE.Mesh(geo, mat);
    this.gridOverlay.position.y = 0.035;
    this.gridOverlay.renderOrder = 1;
    // Lift the overlay over hills by draping a copy per hill cell.
    this.group.add(this.gridOverlay);
    for (let y = 0; y < ch.terrain.height; y++)
      for (let x = 0; x < ch.terrain.width; x++)
        if (cellKind(ch, x, y) === 'hill') {
          const p = cellCenter(ch, x, y);
          const s = new THREE.Mesh(new THREE.PlaneGeometry(TILE * 0.9, TILE * 0.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff6e0, transparent: true, opacity: 0.18, depthWrite: false }));
          s.position.set(p.x, HILL + 0.03, p.z);
          this.gridOverlay.add(s);
          s.position.sub(this.gridOverlay.position);
        }
  }

  private inBuildArea(x: number, z: number, pad = 0.9) {
    return Math.abs(x) < this.halfW + pad && Math.abs(z) < this.halfH + pad;
  }

  private onRiver(x: number, z: number, pad = 0.6) {
    return this.riverRects().some((r) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad);
  }

  private buildTrees() {
    const count = this.quality === 'low' ? 60 : this.quality === 'medium' ? 110 : 160;
    const positions: { x: number; z: number; s: number }[] = [];
    let seed = 42 + this.ch.number * 7;
    const r = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let guard = 0;
    while (positions.length < count && guard++ < count * 30) {
      const ang = r() * Math.PI * 2;
      const rad = 3 + r() * 26;
      const x = Math.cos(ang) * (this.halfW + rad);
      const z = Math.sin(ang) * (this.halfH + rad) - 2;
      if (this.inBuildArea(x, z, 1.4) || this.onRiver(x, z, 1.0)) continue;
      if (z < -this.halfH - 4 && Math.abs(x - 6) < 5) continue; // keep the ferris wheel clear
      positions.push({ x, z, s: 0.7 + r() * 0.8 });
    }
    // Old protected trees on 't' cells.
    for (let y = 0; y < this.ch.terrain.height; y++)
      for (let x = 0; x < this.ch.terrain.width; x++)
        if (cellKind(this.ch, x, y) === 'tree') {
          const p = cellCenter(this.ch, x, y);
          positions.push({ x: p.x, z: p.z, s: 1.35 });
        }
    const detail = this.quality === 'high' ? 2 : 1;
    if (this.canyon) {
      this.buildCacti(positions.filter((_, i) => i % 2 === 0), r);
      this.buildGrass();
      return;
    }
    const crownGeos = [leafyCrown(3, detail), leafyCrown(17, detail), conifer(5), conifer(23)];
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.95 });
    const crownMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    const n = positions.length;
    const trunks = new THREE.InstancedMesh(trunk(), trunkMat, n);
    const crowns = crownGeos.map((g) => new THREE.InstancedMesh(g, crownMat, n));
    const counts = [0, 0, 0, 0];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    const greens = this.ch.mood === 'night' ? ['#3f6a52', '#355f45', '#4a7656'] : this.ch.mood === 'sunset' || this.ch.mood === 'golden' ? ['#6d8f44', '#80a04a', '#5a7c3e', '#9aa04a'] : ['#5c9147', '#6ea552', '#4b7d40', '#7eae58'];
    positions.forEach((p, i) => {
      const s = p.s;
      const kind = r() < 0.35 ? 2 + (i % 2) : i % 2;
      const conif = kind >= 2;
      q.setFromEuler(new THREE.Euler(0, r() * 6.28, 0));
      const th = conif ? 0.35 : 0.75 + r() * 0.2;
      m4.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(s, s * th, s));
      trunks.setMatrixAt(i, m4);
      col.set(greens[i % greens.length]!);
      col.offsetHSL((r() - 0.5) * 0.02, 0, (r() - 0.5) * 0.08);
      const hs = s * (0.9 + r() * 0.3);
      m4.compose(new THREE.Vector3(p.x, s * th * (conif ? 0.4 : 0.82), p.z), q, new THREE.Vector3(hs, hs * (conif ? 1.05 : 0.95), hs));
      const im = crowns[kind]!;
      im.setMatrixAt(counts[kind]!, m4);
      im.setColorAt(counts[kind]!++, col);
    });
    crowns.forEach((im, k) => (im.count = counts[k]!));
    for (const im of [trunks, ...crowns]) {
      im.castShadow = this.quality !== 'low';
      im.receiveShadow = true;
      this.group.add(im);
    }
    this.buildGrass();
  }

  /** Desert planting for canyon days: saguaros and dry shrubs. */
  private buildCacti(positions: { x: number; z: number; s: number }[], r: () => number) {
    const geos = [cactus(4), cactus(11), desertShrub(2), desertShrub(9)];
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const ims = geos.map((g) => new THREE.InstancedMesh(g, mat, positions.length));
    const counts = [0, 0, 0, 0];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    const tints = ['#5f8a4a', '#6f9652', '#8a8f52', '#9a8a5a'];
    positions.forEach((p, i) => {
      const k = r() < 0.45 ? i % 2 : 2 + (i % 2);
      q.setFromEuler(new THREE.Euler(0, r() * 6.28, 0));
      const s = p.s * (k < 2 ? 0.9 : 0.7);
      m4.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(s, s, s));
      const im = ims[k]!;
      im.setMatrixAt(counts[k]!, m4);
      im.setColorAt(counts[k]!++, col.set(tints[k]!).offsetHSL(0, 0, (r() - 0.5) * 0.08));
    });
    ims.forEach((im, k) => {
      im.count = counts[k]!;
      im.castShadow = this.quality !== 'low';
      im.receiveShadow = true;
      this.group.add(im);
    });
  }

  /** Grass tufts and wildflowers off the board, thickest along the banks. */
  private buildGrass() {
    const count = this.quality === 'low' ? 350 : this.quality === 'medium' ? 900 : 1800;
    const r = rng(101 + this.ch.number);
    const tuftMat = new THREE.MeshStandardMaterial({ map: grassBladeTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95, color: this.canyon ? 0xe8c070 : this.ch.mood === 'night' ? 0x5a7568 : 0x9fb882 });
    const tufts = new THREE.InstancedMesh(tuftGeometry(), tuftMat, count);
    const flowerGeo = new THREE.IcosahedronGeometry(0.035, 0);
    const flowers = new THREE.InstancedMesh(flowerGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), Math.floor(count / 4));
    const palette = ['#f4f1e6', '#f2c94c', '#e7837a', '#b99be0', '#f6f0b2'];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    let t = 0;
    let f = 0;
    let guard = 0;
    while (t < count && guard++ < count * 20) {
      const x = (r() - 0.5) * 60;
      const z = (r() - 0.5) * 50;
      if (this.inBuildArea(x, z, 0.7) || this.onRiver(x, z, 0.25)) continue;
      // Denser near the river banks and the board edge.
      const nearBank = this.onRiver(x, z, 1.4);
      if (!nearBank && r() < 0.45) continue;
      q.setFromEuler(new THREE.Euler(0, r() * 6.28, 0));
      const sc = 0.7 + r() * 0.9;
      m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(sc, sc * (0.8 + r() * 0.6), sc));
      tufts.setMatrixAt(t++, m4);
      if (this.canyon && r() < 0.6) continue;
      if (!this.canyon && f < flowers.count && r() < 0.25) {
        m4.compose(new THREE.Vector3(x + (r() - 0.5) * 0.2, 0.16 * sc, z + (r() - 0.5) * 0.2), q, new THREE.Vector3(1, 0.6, 1));
        flowers.setMatrixAt(f, m4);
        flowers.setColorAt(f++, col.set(palette[Math.floor(r() * palette.length)]!));
      }
    }
    tufts.count = t;
    flowers.count = f;
    tufts.receiveShadow = true;
    this.group.add(tufts, flowers);
  }

  private buildRocksAndBridges() {
    const ch = this.ch;
    const rockMat = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: this.canyon ? 0xc9825a : 0xbdb6a8, roughness: 0.95, flatShading: true });
    const rockGeo = new THREE.DodecahedronGeometry(0.35, 0);
    const rocks: THREE.Matrix4[] = [];
    let seed = 9;
    const r = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const addRock = (x: number, y: number, z: number, s: number) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 3, r() * 3, r() * 3)), new THREE.Vector3(s, s * 0.7, s));
      rocks.push(m);
    };
    for (let y = 0; y < ch.terrain.height; y++)
      for (let x = 0; x < ch.terrain.width; x++) {
        const k = cellKind(ch, x, y);
        const p = cellCenter(ch, x, y);
        if (k === 'rock') for (let i = 0; i < 5; i++) addRock(p.x + (r() - 0.5) * 1.3, 0.1, p.z + (r() - 0.5) * 1.3, 0.6 + r() * 0.8);
        if (k === 'bridge') {
          const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.85 });
          const deck = new THREE.Mesh(new THREE.BoxGeometry(TILE * 0.95, 0.1, TILE * 1.35), wood);
          deck.position.set(p.x, 0.02, p.z);
          deck.castShadow = deck.receiveShadow = true;
          this.group.add(deck);
          const postMat = new THREE.MeshStandardMaterial({ color: 0x4a3426, roughness: 0.9 });
          for (const sx of [-1, 1])
            for (const sz of [-1, 1]) {
              const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 6), postMat);
              post.position.set(p.x + sx * TILE * 0.47, -0.2, p.z + sz * TILE * 0.6);
              this.group.add(post);
            }
          // Festival flags on bridges.
          const flag = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 3), new THREE.MeshStandardMaterial({ color: 0xe0a33a }));
          flag.position.set(p.x + TILE * 0.47, 0.55, p.z - TILE * 0.6);
          flag.rotation.z = Math.PI / 2;
          this.group.add(flag);
        }
      }
    // Riverbank stones.
    for (const rc of this.riverRects()) {
      for (let x = Math.max(rc.x0, -30); x < Math.min(rc.x1, 30); x += 0.9) {
        if (r() < 0.55) addRock(x + r() * 0.5, -0.1, rc.z0 - 0.05 + r() * 0.2, 0.35 + r() * 0.5);
        if (r() < 0.55) addRock(x + r() * 0.5, -0.1, rc.z1 + 0.05 - r() * 0.2, 0.35 + r() * 0.5);
        if (r() < 0.12) addRock(x, -0.3, (rc.z0 + rc.z1) / 2 + (r() - 0.5), 0.4 + r() * 0.4);
      }
    }
    const im = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
    rocks.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = this.quality !== 'low';
    im.receiveShadow = true;
    this.group.add(im);
  }

  private buildStation() {
    const ch = this.ch;
    const p = cellCenter(ch, ch.station.x, ch.station.y);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(p.x + x, y, p.z + z);
      m.castShadow = shadow;
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    };
    const stone = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xe6dccb, roughness: 0.9 });
    const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), color: 0xc9a27a, roughness: 0.75 });
    const green = new THREE.MeshStandardMaterial({ color: 0x23463a, roughness: 0.5, metalness: 0.25 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xd8b25a, roughness: 0.3, metalness: 0.9 });
    const safety = new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.6 });

    // Boarding platform with a safety edge and a timber deck.
    add(new THREE.BoxGeometry(TILE * 0.98, 0.26, 0.72), stone, 0, 0.13, -0.66);
    add(new THREE.BoxGeometry(TILE * 0.98, 0.02, 0.62), wood, 0, 0.27, -0.7, false);
    add(new THREE.BoxGeometry(TILE * 0.98, 0.022, 0.06), safety, 0, 0.272, -0.33, false);
    // Low back wall with a brass rail (the queue side).
    add(new THREE.BoxGeometry(TILE * 0.98, 0.32, 0.08), green, 0, 0.42, -0.98);
    add(new THREE.CylinderGeometry(0.018, 0.018, TILE * 0.98, 8).rotateZ(Math.PI / 2), brass, 0, 0.6, -0.98, false);

    // Turned posts.
    const postGeo = new THREE.LatheGeometry(
      [new THREE.Vector2(0.075, 0), new THREE.Vector2(0.075, 0.08), new THREE.Vector2(0.045, 0.12), new THREE.Vector2(0.04, 1.42), new THREE.Vector2(0.065, 1.48), new THREE.Vector2(0.07, 1.56), new THREE.Vector2(0, 1.56)],
      10
    );
    for (const dx of [-0.88, 0.88]) for (const dz of [-0.95, 0.6]) add(postGeo, green, dx, dz < 0 ? 0.26 : 0, dz);

    // Gabled roof: two striped slopes on a dark ridge beam, high enough for the ride camera.
    const roofMat = new THREE.MeshStandardMaterial({ map: stripeTexture('#f1e6cf', '#b5452f', 8), roughness: 0.75, side: THREE.DoubleSide });
    const span = 1.9;
    const pitch = 0.42;
    for (const side of [-1, 1]) {
      const slope = add(new THREE.BoxGeometry(TILE * 1.08, 0.04, span / 2 / Math.cos(pitch) + 0.12), roofMat, 0, 0, 0);
      slope.rotation.x = side * pitch;
      slope.position.set(p.x, 1.62 + Math.tan(pitch) * span * 0.25, p.z - 0.18 + side * (span / 4 + 0.02));
    }
    add(new THREE.BoxGeometry(TILE * 1.1, 0.07, 0.07), green, 0, 1.62 + Math.tan(pitch) * span * 0.5, -0.18);
    // Scalloped valance along both eaves.
    const val = document.createElement('canvas');
    val.width = 256;
    val.height = 32;
    const vg = val.getContext('2d')!;
    for (let i = 0; i < 8; i++) {
      vg.fillStyle = i % 2 ? '#f1e6cf' : '#b5452f';
      vg.beginPath();
      vg.moveTo(i * 32, 0);
      vg.lineTo(i * 32 + 32, 0);
      vg.lineTo(i * 32 + 32, 14);
      vg.arc(i * 32 + 16, 14, 16, 0, Math.PI);
      vg.fill();
    }
    const vTex = new THREE.CanvasTexture(val);
    vTex.colorSpace = THREE.SRGBColorSpace;
    const vMat = new THREE.MeshStandardMaterial({ map: vTex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
    for (const dz of [-0.18 - span / 2 - 0.06, -0.18 + span / 2 + 0.06]) add(new THREE.PlaneGeometry(TILE * 1.08, 0.16), vMat, 0, 1.55, dz, false);

    // Marquee sign on the ridge with bulbs that glow.
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#17332d';
    g.beginPath();
    g.roundRect(4, 4, 504, 120, 24);
    g.fill();
    g.strokeStyle = '#d8b25a';
    g.lineWidth = 8;
    g.stroke();
    g.fillStyle = '#f5e7c8';
    g.font = '900 54px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('COASTER CLUB', 256, 68);
    const sTex = new THREE.CanvasTexture(c);
    sTex.colorSpace = THREE.SRGBColorSpace;
    sTex.anisotropy = 4;
    const signMat = new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.5 });
    const ridgeY = 1.62 + Math.tan(pitch) * span * 0.5;
    const board = add(new THREE.BoxGeometry(1.3, 0.34, 0.05), signMat, 0, ridgeY + 0.24, -0.18);
    board.castShadow = true;
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffc860, emissiveIntensity: this.mood.lamps ? 3 : 1.4, roughness: 0.3 });
    const bulbGeo = new THREE.SphereGeometry(0.022, 8, 6);
    for (let i = 0; i < 12; i++) {
      const bx = -0.6 + (i / 11) * 1.2;
      for (const dz of [-0.035, 0.035]) {
        add(bulbGeo, bulbMat, bx, ridgeY + 0.43, -0.18 + dz, false);
      }
    }
    if (this.mood.lamps) this.addLamp(p.x, ridgeY + 0.3, p.z - 0.18, 1.1);
  }

  private buildVistas() {
    for (const v of this.ch.vistas) {
      const p = cellCenter(this.ch, v.x, v.y);
      const k = cellKind(this.ch, v.x, v.y);
      const baseY = k === 'water' ? -0.1 : 0;
      // Little wooden viewpoint with a flag and a telescope.
      const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.85 });
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.12, 10), wood);
      deck.position.set(p.x, baseY + 0.12, p.z);
      deck.castShadow = deck.receiveShadow = true;
      this.group.add(deck);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6), new THREE.MeshStandardMaterial({ color: 0x2d2a26 }));
      pole.position.set(p.x + 0.35, baseY + 0.85, p.z);
      this.group.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.3), new THREE.MeshStandardMaterial({ color: 0x2a8a8a, side: THREE.DoubleSide }));
      flag.position.set(p.x + 0.6, baseY + 1.45, p.z);
      this.group.add(flag);
      this.spinners.push({ obj: flag, axis: 'y', speed: 0 });
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.4, 8), new THREE.MeshStandardMaterial({ color: 0xb8893c, metalness: 0.8, roughness: 0.3 }));
      scope.rotation.z = Math.PI / 2.6;
      scope.position.set(p.x - 0.15, baseY + 0.55, p.z);
      this.group.add(scope);
      // Floating eye marker so players can spot viewpoints from any angle.
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      g.fillStyle = '#2a8a8a';
      g.beginPath();
      g.arc(64, 64, 56, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#fffaf0';
      g.lineWidth = 8;
      g.stroke();
      g.fillStyle = '#fffaf0';
      g.beginPath();
      g.ellipse(64, 64, 36, 22, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#17332d';
      g.beginPath();
      g.arc(64, 64, 13, 0, Math.PI * 2);
      g.fill();
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false }));
      // Low over its own cell, so it reads as belonging to the viewpoint, not the cell beyond.
      sp.scale.set(0.5, 0.5, 1);
      sp.position.set(p.x - 0.1, baseY + 0.8, p.z);
      sp.renderOrder = 5;
      sp.userData.vista = true;
      this.group.add(sp);
    }
  }

  private addLamp(x: number, y: number, z: number, s = 1) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sp.scale.set(1.4 * s, 1.4 * s, 1);
    sp.position.set(x, y, z);
    this.group.add(sp);
    this.flickers.push(sp);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07 * s, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe0a0 }));
    bulb.position.set(x, y, z);
    this.group.add(bulb);
  }

  private buildDecor() {
    const hw = this.halfW;
    const hh = this.halfH;
    // Ferris wheel behind the park.
    const wheel = new THREE.Group();
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xe9e1d0, metalness: 0.5, roughness: 0.4 });
    const R = 4.2;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.07, 6, 48), rimMat);
    wheel.add(rim);
    const rim2 = rim.clone();
    rim2.position.z = 0.5;
    wheel.add(rim2);
    const cabinColors = [0xc4573a, 0x2a8a8a, 0xd99a2b, 0x557a94, 0x9a4d8a, 0x5b8f45];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, R, 4), rimMat);
      spoke.position.set((Math.cos(a) * R) / 2, (Math.sin(a) * R) / 2, 0.25);
      spoke.rotation.z = a - Math.PI / 2;
      wheel.add(spoke);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.4, 0.45), new THREE.MeshStandardMaterial({ color: cabinColors[i % cabinColors.length] ?? 0xc4573a, roughness: 0.6 }));
      cab.position.set(Math.cos(a) * R, Math.sin(a) * R - 0.25, 0.25);
      cab.userData.cabin = true;
      wheel.add(cab);
    }
    wheel.position.set(hw * 0.4 + 5, R + 1.2, -hh - 9);
    this.group.add(wheel);
    this.spinners.push({ obj: wheel, axis: 'z', speed: 0.08 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0xd8cfbf, metalness: 0.4, roughness: 0.5 });
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, R + 1.6, 6), legMat);
      leg.position.set(wheel.position.x + s * 1.3, (R + 1.2) / 2, wheel.position.z + 0.25);
      leg.rotation.z = s * 0.28;
      leg.castShadow = true;
      this.group.add(leg);
    }

    // Carousel tent.
    const tentMat = new THREE.MeshStandardMaterial({ map: stripeTexture('#f3e9d6', '#c4573a', 16), roughness: 0.8 });
    const tent = new THREE.Mesh(new THREE.ConeGeometry(1.8, 1.4, 16), tentMat);
    const tx = -hw - 4.5;
    const tz = -hh - 2.5;
    tent.position.set(tx, 2.2, tz);
    tent.castShadow = true;
    this.group.add(tent);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.75, 1.5, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xe8dcc2, side: THREE.DoubleSide, roughness: 0.8 }));
    base.position.set(tx, 0.75, tz);
    this.group.add(base);
    const topper = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshStandardMaterial({ color: 0xd9a03a, metalness: 0.7, roughness: 0.3 }));
    topper.position.set(tx, 2.95, tz);
    this.group.add(topper);
    this.spinners.push({ obj: tent, axis: 'y', speed: 0.25 });

    // Bunting strings along the back path.
    const flagColors = [0xc4573a, 0xd99a2b, 0x2a8a8a, 0xf2e8d5, 0x557a94];
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a2f28 });
    const poles: THREE.Vector3[] = [];
    for (let i = -2; i <= 2; i++) poles.push(new THREE.Vector3((i * (hw + 1)) / 2, 0, -hh - 1.4));
    for (const p of poles) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 2.4, 6), poleMat);
      pole.position.set(p.x, 1.2, p.z);
      pole.castShadow = true;
      this.group.add(pole);
      if (this.mood.lamps) this.addLamp(p.x, 2.45, p.z, 0.8);
    }
    for (let i = 0; i < poles.length - 1; i++) {
      const a = poles[i]!;
      const b = poles[i + 1]!;
      for (let k = 1; k < 10; k++) {
        const u = k / 10;
        const sag = Math.sin(u * Math.PI) * 0.35;
        const f = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 3), new THREE.MeshStandardMaterial({ color: flagColors[(i * 9 + k) % flagColors.length] ?? 0xd99a2b, side: THREE.DoubleSide }));
        f.position.set(THREE.MathUtils.lerp(a.x, b.x, u), 2.3 - sag - 0.12, a.z);
        f.rotation.x = Math.PI;
        this.group.add(f);
      }
    }

    // Distant hills ring.
    // Canyon days get far buttes (flat-topped, red) instead of green hills.
    const hillMat = new THREE.MeshStandardMaterial({ color: this.canyon ? 0xb9744c : this.ch.mood === 'night' ? 0x1d2b33 : 0x6f8a6a, roughness: 1, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const geo = this.canyon
        ? new THREE.CylinderGeometry(4 + (i % 3) * 1.5, 6 + (i % 3) * 2, 6 + (i % 4) * 2.5, 7)
        : new THREE.ConeGeometry(6 + (i % 3) * 2, 5 + (i % 4) * 2.2, 5);
      const m = new THREE.Mesh(geo, hillMat);
      m.position.set(Math.cos(a) * 52, this.canyon ? 2.5 : 1.5, Math.sin(a) * 52);
      this.group.add(m);
    }

    // Park lamps by the build area corners.
    if (this.mood.lamps) {
      for (const [x, z] of [
        [-hw - 0.9, hh + 0.9],
        [hw + 0.9, hh + 0.9],
        [hw + 0.9, -hh - 0.9],
      ] as const) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.6, 6), poleMat);
        post.position.set(x, 0.8, z);
        this.group.add(post);
        this.addLamp(x, 1.65, z, 0.9);
      }
    }
  }

  /** Ground height under a world point inside the build area. */
  groundAt(ch: Challenge, cx: number, cy: number): number {
    const k = cellKind(ch, cx, cy);
    return k === 'hill' ? HILL : 0;
  }

  /** Low-poly cumulus puffs drifting across the sky, tinted by the mood. */
  private buildClouds() {
    if (this.ch.mood === 'night') return;
    const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(this.mood.fog), 0.35);
    const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 1, flatShading: true, emissive: tint, emissiveIntensity: 0.35, fog: false });
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = this.quality === 'low' ? 6 : 11;
    for (let i = 0; i < n; i++) {
      const puffs: THREE.BufferGeometry[] = [];
      const k = 4 + Math.floor(rnd() * 4);
      for (let j = 0; j < k; j++) {
        const r = 1.1 + rnd() * 1.4;
        const g = new THREE.IcosahedronGeometry(r, 1);
        g.scale(1, 0.62, 1);
        g.translate((j - k / 2) * 1.5 + rnd(), rnd() * 0.6, (rnd() - 0.5) * 1.6);
        puffs.push(g);
      }
      const cloud = new THREE.Mesh(mergeGeometries(puffs)!, mat);
      const a = (i / n) * Math.PI * 2 + rnd() * 0.4;
      const d = 34 + rnd() * 18;
      cloud.position.set(Math.cos(a) * d, 13 + rnd() * 8, Math.sin(a) * d);
      cloud.rotation.y = rnd() * Math.PI;
      cloud.userData.drift = 0.15 + rnd() * 0.2;
      this.clouds.push(cloud);
      this.group.add(cloud);
    }
  }

  update(t: number) {
    this.hazardAnim(t);
    for (const c of this.clouds) {
      const d = Math.hypot(c.position.x, c.position.z);
      const a = Math.atan2(c.position.z, c.position.x) + (c.userData.drift as number) * 0.0006;
      c.position.x = Math.cos(a) * d;
      c.position.z = Math.sin(a) * d;
    }
    for (const w of this.water) w.uniforms.uTime!.value = t;
    for (const s of this.spinners) {
      if (s.speed === 0) {
        s.obj.rotation.y = Math.sin(t * 2) * 0.25;
        continue;
      }
      s.obj.rotation[s.axis] = t * s.speed;
      if (s.axis === 'z')
        s.obj.children.forEach((c) => {
          if (c.userData.cabin) c.rotation.z = -t * s.speed;
        });
    }
    this.flickers.forEach((f, i) => {
      const k = 1 + Math.sin(t * 3 + i * 1.7) * 0.06;
      f.scale.setScalar(1.3 * k);
    });
  }
}

export { BASE };

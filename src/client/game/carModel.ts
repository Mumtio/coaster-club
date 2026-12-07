// The coaster car: an authored hero model built from extruded profiles,
// rounded boxes and lathed parts. Local frame: −Z is forward, +Y up.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { steelTexture } from './textures';

type CarMats = {
  paint: THREE.MeshPhysicalMaterial;
  cream: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  frame: THREE.MeshStandardMaterial;
  wheel: THREE.MeshStandardMaterial;
  hub: THREE.MeshStandardMaterial;
  seat: THREE.MeshStandardMaterial;
  bar: THREE.MeshStandardMaterial;
  lamp: THREE.MeshStandardMaterial;
  tail: THREE.MeshStandardMaterial;
};

let MATS: CarMats | null = null;
function mats(): CarMats {
  if (MATS) return MATS;
  MATS = {
    // Clearcoated enamel over a brushed base: reads as painted steel up close.
    paint: new THREE.MeshPhysicalMaterial({ map: steelTexture('#b8382a'), color: 0xffffff, metalness: 0.25, roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.18 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xf1e2c2, roughness: 0.45, metalness: 0.05 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.16, metalness: 1.0 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x2b2a2c, roughness: 0.55, metalness: 0.7 }),
    wheel: new THREE.MeshStandardMaterial({ color: 0x3d4a57, roughness: 0.62, metalness: 0.0 }),
    hub: new THREE.MeshStandardMaterial({ color: 0xb9b5ae, roughness: 0.3, metalness: 0.9 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x3b2620, roughness: 0.72, metalness: 0.0 }),
    bar: new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.35, metalness: 0.3 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff1c8, emissive: 0xffd88a, emissiveIntensity: 2.4, roughness: 0.2 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x5a0d08, emissive: 0xff3a22, emissiveIntensity: 1.2, roughness: 0.3 }),
  };
  return MATS;
}

const HALF_W = 0.24;

/** Side profile (z, y): rear is +z. The lead car gets a swept nose. */
function profile(lead: boolean): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0.31, 0.09);
  s.lineTo(0.31, 0.3);
  s.quadraticCurveTo(0.31, 0.37, 0.24, 0.37);
  s.lineTo(0.12, 0.37);
  s.quadraticCurveTo(0.02, 0.37, -0.04, 0.3);
  s.lineTo(-0.16, 0.27);
  if (lead) {
    s.quadraticCurveTo(-0.34, 0.26, -0.44, 0.17);
    s.quadraticCurveTo(-0.48, 0.12, -0.44, 0.09);
  } else {
    s.quadraticCurveTo(-0.31, 0.27, -0.31, 0.18);
    s.lineTo(-0.31, 0.09);
  }
  s.lineTo(0.31, 0.09);
  return s;
}

/** Extrude a (z, y) profile across x, centred on `x`. */
function sidePanel(shape: THREE.Shape, depth: number, x: number, bevel = 0.012): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 10 });
  g.rotateY(-Math.PI / 2); // shape X → world Z, extrusion → world −X
  g.translate(x + depth / 2, 0, 0);
  return g;
}

function numberTexture(n: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f1e2c2';
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = '#3a1d16';
  g.stroke();
  g.fillStyle = '#3a1d16';
  g.font = 'bold 36px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 32, 35);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** One wheel assembly: road wheel on top of the rail, guide wheel outside, upstop below. */
function bogie(M: CarMats, side: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const rail = side * 0.17;
  const yoke = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.13, 0.12, 2, 0.015), M.frame);
  yoke.position.set(rail + side * 0.055, 0.02, z);
  g.add(yoke);
  const wheel = (r: number, w: number, x: number, y: number, axis: 'x' | 'y') => {
    const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 14), M.wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, w + 0.006, 10), M.hub);
    for (const m of [tyre, hub]) {
      if (axis === 'x') m.rotation.z = Math.PI / 2;
      m.position.set(x, y, z);
      g.add(m);
    }
  };
  wheel(0.045, 0.035, rail, 0.075, 'x'); // road wheel, above the rail
  wheel(0.03, 0.03, rail, -0.035, 'x'); // upstop wheel, under the rail
  wheel(0.03, 0.03, rail + side * 0.065, 0.02, 'y'); // guide wheel, outside
  return g;
}

/** Build one car. Returns the group; rider parts are added by Train. */
export function buildCar(index: number, lead: boolean): THREE.Group {
  const M = mats();
  const root = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };

  // Chassis and wheel bogies.
  add(new RoundedBoxGeometry(0.4, 0.05, 0.6, 2, 0.015).translate(0, 0.1, 0), M.frame);
  for (const side of [-1, 1]) for (const z of [-0.2, 0.2]) root.add(bogie(M, side, z));
  // Coupler bar to the next car.
  if (index > 0 || lead) add(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 8).rotateX(Math.PI / 2).translate(0, 0.1, 0.38), M.chrome, false);

  // Tub floor and the two sculpted side panels.
  const shape = profile(lead);
  add(sidePanel(shape, HALF_W * 2 - 0.08, 0, 0.01).scale(1, 0.62, 1).translate(0, 0.045, 0), M.paint);
  for (const side of [-1, 1]) add(sidePanel(shape, 0.035, side * (HALF_W - 0.02)), M.paint);

  // Cream coach stripe and chrome rim on each side.
  for (const side of [-1, 1]) {
    const x = side * (HALF_W + 0.006);
    const stripe = add(new THREE.BoxGeometry(0.008, 0.026, lead ? 0.7 : 0.58).translate(x, 0.17, lead ? -0.06 : 0), M.cream, false);
    stripe.receiveShadow = false;
    const rimPts = [new THREE.Vector3(x, 0.355, 0.28), new THREE.Vector3(x, 0.375, 0.17), new THREE.Vector3(x, 0.37, 0.05), new THREE.Vector3(x, 0.3, -0.06), new THREE.Vector3(x, 0.275, -0.18)];
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts), 16, 0.012, 6), M.chrome, false);
    // Number roundel.
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.055, 20), new THREE.MeshStandardMaterial({ map: numberTexture(index + 1), roughness: 0.5 }));
    disc.position.set(x + side * 0.003, 0.25, 0.18);
    disc.rotation.y = side * Math.PI / 2;
    root.add(disc);
  }

  // Seat with a padded headrest.
  add(new RoundedBoxGeometry(0.38, 0.06, 0.24, 3, 0.025).translate(0, 0.25, 0.1), M.seat);
  add(new RoundedBoxGeometry(0.38, 0.24, 0.06, 3, 0.025).translate(0, 0.36, 0.22), M.seat);
  add(new RoundedBoxGeometry(0.16, 0.1, 0.05, 3, 0.02).translate(0, 0.5, 0.235), M.seat);

  // Safety-yellow lap bar.
  const barPts = [new THREE.Vector3(-0.16, 0.27, 0.0), new THREE.Vector3(-0.15, 0.36, -0.06), new THREE.Vector3(0, 0.38, -0.08), new THREE.Vector3(0.15, 0.36, -0.06), new THREE.Vector3(0.16, 0.27, 0.0)];
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(barPts), 20, 0.016, 8), M.bar, false);

  // Dashboard cowl with chrome edge.
  add(new RoundedBoxGeometry(HALF_W * 2 - 0.06, 0.07, 0.08, 2, 0.02).translate(0, 0.28, -0.14), M.paint);
  add(new THREE.CylinderGeometry(0.01, 0.01, HALF_W * 2 - 0.06, 6).rotateZ(Math.PI / 2).translate(0, 0.32, -0.17), M.chrome, false);

  if (lead) {
    // Headlamps in chrome bezels, and a small dorsal fin.
    for (const sx of [-0.12, 0.12]) {
      add(new THREE.CylinderGeometry(0.04, 0.04, 0.025, 16).rotateX(Math.PI / 2).translate(sx, 0.16, -0.445), M.chrome, false);
      add(new THREE.CircleGeometry(0.03, 16).rotateY(Math.PI).translate(sx, 0.16, -0.459), M.lamp, false);
    }
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 6).translate(0, 0.32, -0.25), M.chrome, false);
  } else {
    for (const sx of [-0.15, 0.15]) add(new THREE.BoxGeometry(0.05, 0.025, 0.01).translate(sx, 0.2, 0.33), M.tail, false);
  }
  // Rear: the coach stripe wraps round, over a chrome bumper.
  add(new THREE.BoxGeometry(HALF_W * 2 + 0.012, 0.026, 0.008).translate(0, 0.17, 0.326), M.cream, false);
  add(new RoundedBoxGeometry(HALF_W * 2 - 0.02, 0.035, 0.03, 2, 0.012).translate(0, 0.11, 0.33), M.chrome, false);
  return root;
}

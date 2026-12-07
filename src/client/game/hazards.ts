// Hazard cells on the board: a hatch on the grid, a floating icon, and props
// that show what will happen (falling rocks, wind, worn rails, a gorge).
import * as THREE from 'three';
import type { Challenge } from '../../shared/core/types';
import { cellKind, isHazard, type HazardKind } from '../../shared/core/engine';
import { cellCenter, TILE } from './track';
import { crag, grassBladeTexture, tuftGeometry } from './nature';

export const HAZARD_COLORS: Record<HazardKind, string> = {
  rockfall: '#e08a2c',
  gust: '#5aa6d6',
  worn: '#c2412f',
  chasm: '#8a5a33',
};

/** Draw the hazard pictogram into a 2D context centred at (cx, cy), size s. */
export function drawHazardGlyph(g: CanvasRenderingContext2D, kind: HazardKind, cx: number, cy: number, s: number) {
  g.save();
  g.translate(cx, cy);
  g.scale(s / 100, s / 100);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.fillStyle = '#fffaf0';
  g.strokeStyle = '#fffaf0';
  if (kind === 'rockfall') {
    // Three falling rocks with motion lines.
    const rock = (x: number, y: number, r: number) => {
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const rr = r * (0.8 + ((i * 37) % 5) * 0.06);
        g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      g.closePath();
      g.fill();
    };
    rock(-14, 18, 16);
    rock(16, -4, 12);
    rock(-6, -22, 9);
    g.lineWidth = 5;
    for (const [x, y] of [[16, -28], [26, -24], [-6, -40]] as const) {
      g.beginPath();
      g.moveTo(x, y - 12);
      g.lineTo(x, y);
      g.stroke();
    }
  } else if (kind === 'gust') {
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(-36, -14);
    g.lineTo(14, -14);
    g.arc(14, -24, 10, Math.PI / 2, -Math.PI / 1.2, true);
    g.stroke();
    g.beginPath();
    g.moveTo(-36, 6);
    g.lineTo(26, 6);
    g.stroke();
    g.beginPath();
    g.moveTo(-28, 24);
    g.lineTo(8, 24);
    g.arc(8, 34, 10, -Math.PI / 2, Math.PI / 1.2, false);
    g.stroke();
  } else if (kind === 'worn') {
    // A rail with a jagged break.
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(-38, 10);
    g.lineTo(-6, 10);
    g.lineTo(-1, 2);
    g.moveTo(6, 16);
    g.lineTo(10, 8);
    g.lineTo(38, 8);
    g.stroke();
    g.lineWidth = 6;
    for (const x of [-26, -12, 22, 34]) {
      g.beginPath();
      g.moveTo(x, -4);
      g.lineTo(x, 24);
      g.stroke();
    }
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-4, -26);
    g.lineTo(4, -14);
    g.lineTo(-2, -10);
    g.lineTo(6, 0);
    g.stroke();
  } else {
    // Gorge: two cliff edges and a drop.
    g.beginPath();
    g.moveTo(-42, -10);
    g.lineTo(-12, -10);
    g.lineTo(-8, 34);
    g.lineTo(-42, 34);
    g.fill();
    g.beginPath();
    g.moveTo(42, -10);
    g.lineTo(12, -10);
    g.lineTo(8, 34);
    g.lineTo(42, 34);
    g.fill();
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(0, -36);
    g.lineTo(0, 8);
    g.moveTo(-9, -2);
    g.lineTo(0, 10);
    g.lineTo(9, -2);
    g.stroke();
  }
  g.restore();
}

const glyphCache = new Map<HazardKind, string>();
/** A rounded hazard badge as a data URL, for HTML (editor, help card). */
export function glyphURL(kind: HazardKind): string {
  const hit = glyphCache.get(kind);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d')!;
  g.fillStyle = HAZARD_COLORS[kind];
  g.beginPath();
  g.roundRect(2, 2, 44, 44, 10);
  g.fill();
  drawHazardGlyph(g, kind, 24, 24, 34);
  const url = c.toDataURL();
  glyphCache.set(kind, url);
  return url;
}

const iconCache = new Map<HazardKind, THREE.CanvasTexture>();
export function hazardIcon(kind: HazardKind): THREE.CanvasTexture {
  const hit = iconCache.get(kind);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  // Warning-sign diamond.
  g.translate(64, 64);
  g.rotate(Math.PI / 4);
  g.fillStyle = HAZARD_COLORS[kind];
  g.strokeStyle = '#fffaf0';
  g.lineWidth = 7;
  const r = 38;
  g.beginPath();
  g.roundRect(-r, -r, r * 2, r * 2, 10);
  g.fill();
  g.stroke();
  g.setTransform(1, 0, 0, 1, 0, 0);
  drawHazardGlyph(g, kind, 64, 64, 60);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  iconCache.set(kind, t);
  return t;
}

/** Paint hazard hatching for one grid cell on the board overlay canvas. */
export function paintHazardCell(g: CanvasRenderingContext2D, kind: HazardKind, x: number, y: number, px: number) {
  g.save();
  g.beginPath();
  g.rect(x * px + 4, y * px + 4, px - 8, px - 8);
  g.clip();
  const see = kind === 'chasm'; // keep the gorge visible through the marking
  g.fillStyle = HAZARD_COLORS[kind] + (see ? '00' : '22');
  g.fillRect(x * px, y * px, px, px);
  g.strokeStyle = HAZARD_COLORS[kind] + (see ? '40' : '66');
  g.lineWidth = 3;
  for (let i = -px; i < px * 2; i += 14) {
    g.beginPath();
    g.moveTo(x * px + i, y * px);
    g.lineTo(x * px + i + px, y * px + px);
    g.stroke();
  }
  g.restore();
  g.strokeStyle = HAZARD_COLORS[kind];
  g.lineWidth = 3;
  g.strokeRect(x * px + 4, y * px + 4, px - 8, px - 8);
}

type Anim = (t: number) => void;

/** A road-style warning triangle on a post, showing the hazard glyph. */
function warningSign(kind: HazardKind, x: number, z: number, postMat: THREE.Material): THREE.Group {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2f2ee';
  g.beginPath();
  g.moveTo(64, 6);
  g.lineTo(124, 116);
  g.lineTo(4, 116);
  g.closePath();
  g.fill();
  g.fillStyle = '#c2412f';
  g.beginPath();
  g.moveTo(64, 14);
  g.lineTo(117, 111);
  g.lineTo(11, 111);
  g.closePath();
  g.fill();
  g.fillStyle = '#f7d046';
  g.beginPath();
  g.moveTo(64, 34);
  g.lineTo(100, 101);
  g.lineTo(28, 101);
  g.closePath();
  g.fill();
  // Dark glyph on the yellow field.
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = 128;
  const tg = tmp.getContext('2d')!;
  drawHazardGlyph(tg, kind, 64, 64, 100);
  tg.globalCompositeOperation = 'source-in';
  tg.fillStyle = '#1d1a17';
  tg.fillRect(0, 0, 128, 128);
  g.drawImage(tmp, 40, 52, 48, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const grp = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.62, 6), postMat);
  post.position.y = 0.31;
  post.castShadow = true;
  grp.add(post);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5 }));
  plate.position.set(0, 0.66, 0.02);
  plate.castShadow = true;
  grp.add(plate);
  grp.position.set(x, 0, z);
  grp.rotation.y = 0.5;
  return grp;
}

/** Props and icons for every hazard cell. Returns the per-frame animator. */
export function buildHazards(ch: Challenge, group: THREE.Group, rockMat: THREE.Material): Anim {
  const anims: Anim[] = [];
  const signPost = new THREE.MeshStandardMaterial({ color: 0x3a3430, roughness: 0.7 });
  for (let y = 0; y < ch.terrain.height; y++)
    for (let x = 0; x < ch.terrain.width; x++) {
      const k = cellKind(ch, x, y);
      if (!isHazard(k)) continue;
      const p = cellCenter(ch, x, y);
      const seed = x * 31 + y * 17;
      // Floating icon (build mode only, like viewpoint markers).
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: hazardIcon(k), depthTest: false }));
      sp.scale.set(0.46, 0.46, 1);
      sp.position.set(p.x + 0.32, k === 'chasm' ? 0.55 : 0.75, p.z - 0.32);
      sp.renderOrder = 5;
      sp.userData.vista = true;
      group.add(sp);
      const corner = new THREE.Vector3(p.x - TILE * 0.38, 0, p.z - TILE * 0.38);

      if (k === 'rockfall') {
        // A weathered outcrop at the back corner, a scree fan spilling into
        // the cell, a warning sign, and pebbles that tumble down the scree.
        const tint = (rockMat as THREE.MeshStandardMaterial).color;
        const cragMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, color: tint.clone().lerp(new THREE.Color(0xffffff), 0.35) });
        const rock = new THREE.Mesh(crag(seed + 3), cragMat);
        rock.position.set(p.x - TILE * 0.28, 0, p.z - TILE * 0.3);
        rock.rotation.y = 0.6 + (seed % 5) * 0.3;
        rock.scale.setScalar(0.85);
        rock.castShadow = rock.receiveShadow = true;
        group.add(rock);
        const scree = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), rockMat, 26);
        const m4 = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        let rs = seed * 9301 + 49297;
        const rnd = () => ((rs = (rs * 9301 + 49297) % 233280) / 233280);
        for (let i = 0; i < scree.count; i++) {
          // Fan out from the base of the crag, bigger stones further down.
          const t = Math.sqrt(rnd());
          const ang = -0.2 + rnd() * 1.9;
          const d = 0.35 + t * 0.75;
          const sz = 0.025 + t * 0.05 + rnd() * 0.025;
          q.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3));
          m4.compose(new THREE.Vector3(rock.position.x + Math.cos(ang) * d, sz * 0.5, rock.position.z + Math.sin(ang) * d), q, new THREE.Vector3(sz, sz * 0.7, sz));
          scree.setMatrixAt(i, m4);
        }
        scree.castShadow = true;
        scree.receiveShadow = true;
        group.add(scree);
        group.add(warningSign(k, p.x + TILE * 0.38, p.z - TILE * 0.42, signPost));
        const pebbles: { m: THREE.Mesh; off: number; dir: number }[] = [];
        for (let i = 0; i < 3; i++) {
          const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.04 + i * 0.012, 0), rockMat);
          m.castShadow = true;
          group.add(m);
          pebbles.push({ m, off: i * 1.7 + seed * 0.37, dir: 0.2 + i * 0.5 });
        }
        const top = new THREE.Vector3(rock.position.x + 0.1, 0.9, rock.position.z + 0.1);
        anims.push((t) => {
          for (const pb of pebbles) {
            // One drop every ~4 s: fall, bounce twice down the scree, rest, vanish.
            const ph = ((t + pb.off) % 4) / 4;
            const life = ph * 4;
            const out = new THREE.Vector3(Math.cos(pb.dir), 0, Math.sin(pb.dir));
            let y: number;
            let dist: number;
            if (life < 0.45) {
              y = top.y - 4.9 * life * life;
              dist = life * 0.5;
            } else if (life < 1.1) {
              const u = life - 0.45;
              y = Math.max(0.03, 0.18 + 1.1 * u - 4.9 * u * u * 1.6);
              dist = 0.22 + u * 0.9;
            } else {
              y = 0.03;
              dist = 0.8 + Math.min(0.15, (life - 1.1) * 0.2);
            }
            pb.m.position.set(top.x + out.x * dist, y, top.z + out.z * dist);
            pb.m.rotation.set(life * 9, life * 6, 0);
            pb.m.visible = life < 2.6;
          }
        });
      } else if (k === 'gust') {
        // Airport-style striped windsock, swaying grass, and gusts of dust.
        const poleMat = new THREE.MeshStandardMaterial({ color: 0xd8d4cc, metalness: 0.6, roughness: 0.4 });
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 1.5, 8), poleMat);
        pole.position.set(corner.x, 0.75, corner.z);
        pole.castShadow = true;
        group.add(pole);
        const sock = new THREE.Group();
        for (let i = 0; i < 5; i++) {
          const r0 = 0.11 - i * 0.014;
          const seg = new THREE.Mesh(
            new THREE.CylinderGeometry(r0 - 0.014, r0, 0.15, 14, 1, true).rotateZ(Math.PI / 2).translate(0.075 + i * 0.15, 0, 0),
            new THREE.MeshStandardMaterial({ color: i % 2 ? 0xf4f1ea : 0xe8562f, side: THREE.DoubleSide, roughness: 0.8 }),
          );
          seg.castShadow = true;
          sock.add(seg);
        }
        sock.add(new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.008, 6, 18).rotateY(Math.PI / 2), poleMat));
        sock.position.set(corner.x, 1.42, corner.z);
        group.add(sock);
        // Grass that leans with the wind.
        const tufts: THREE.Mesh[] = [];
        const tuftMat = new THREE.MeshStandardMaterial({ map: grassBladeTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95, color: 0xb8c98c });
        const tuftGeo = tuftGeometry();
        for (let i = 0; i < 9; i++) {
          const bl = new THREE.Mesh(tuftGeo, tuftMat);
          bl.scale.setScalar(1.3 + (i % 3) * 0.3);
          bl.position.set(p.x - 0.7 + ((i * 37) % 11) * 0.13, 0, p.z - 0.6 + ((i * 53) % 9) * 0.15);
          group.add(bl);
          tufts.push(bl);
        }
        // Dust gusts: soft streak cards sweeping across the cell.
        const dc = document.createElement('canvas');
        dc.width = 128;
        dc.height = 16;
        const dg = dc.getContext('2d')!;
        const gr = dg.createLinearGradient(0, 0, 128, 0);
        gr.addColorStop(0, 'rgba(255,248,230,0)');
        gr.addColorStop(0.6, 'rgba(255,248,230,0.9)');
        gr.addColorStop(1, 'rgba(255,248,230,0)');
        dg.fillStyle = gr;
        dg.fillRect(0, 6, 128, 4);
        const dustTex = new THREE.CanvasTexture(dc);
        const streaks: THREE.Mesh[] = [];
        for (let i = 0; i < 6; i++) {
          const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.06), new THREE.MeshBasicMaterial({ map: dustTex, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide }));
          m.rotation.x = -0.25;
          group.add(m);
          streaks.push(m);
        }
        anims.push((t) => {
          const gustNow = 0.6 + 0.4 * Math.sin(t * 0.9 + seed);
          sock.rotation.y = -0.5 + Math.sin(t * 0.7 + seed) * 0.25;
          sock.rotation.z = -0.35 * (1 - gustNow) + Math.sin(t * 7) * 0.04;
          sock.children.forEach((c, i) => (c.rotation.y = Math.sin(t * 9 + i) * 0.05 * gustNow));
          tufts.forEach((bl, i) => (bl.rotation.z = -0.35 * gustNow + Math.sin(t * 6 + i) * 0.12));
          streaks.forEach((m, i) => {
            const ph = (t * (0.45 + i * 0.05) + i * 0.29) % 1;
            m.position.set(p.x - TILE * 0.7 + ph * TILE * 1.4, 0.12 + (i % 3) * 0.28, p.z - 0.6 + i * 0.22);
            (m.material as THREE.MeshBasicMaterial).opacity = Math.sin(ph * Math.PI) * 0.75 * gustNow;
          });
        });
      } else if (k === 'worn') {
        // A rail repair site: rusty rails off the track, a pile of sleepers,
        // a striped barrier and cones.
        const rust = new THREE.MeshStandardMaterial({ color: 0x7d4428, roughness: 0.75, metalness: 0.5 });
        for (let i = 0; i < 3; i++) {
          const r = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.045, 0.05), rust);
          r.position.set(p.x - 0.1 + i * 0.03, 0.025 + (i === 2 ? 0.045 : 0), p.z + 0.55 + i * 0.09);
          r.rotation.y = 0.15 - i * 0.12;
          r.castShadow = r.receiveShadow = true;
          group.add(r);
        }
        const wood = new THREE.MeshStandardMaterial({ color: 0x5b4330, roughness: 0.95 });
        for (let j = 0; j < 2; j++)
          for (let i = 0; i < 3; i++) {
            const sl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.6), wood);
            sl.position.set(corner.x + 0.15 + i * 0.14 + j * 0.06, 0.03 + j * 0.06, corner.z + 0.35);
            sl.rotation.y = j * 0.12;
            sl.castShadow = sl.receiveShadow = true;
            group.add(sl);
          }
        // A-frame barrier with red/white boards.
        const bc = document.createElement('canvas');
        bc.width = 128;
        bc.height = 16;
        const bg = bc.getContext('2d')!;
        for (let i = 0; i < 9; i++) {
          bg.fillStyle = i % 2 ? '#f4f1ea' : '#c8302a';
          bg.beginPath();
          bg.moveTo(i * 16 - 8, 16);
          bg.lineTo(i * 16, 0);
          bg.lineTo(i * 16 + 16, 0);
          bg.lineTo(i * 16 + 8, 16);
          bg.fill();
        }
        const bTex = new THREE.CanvasTexture(bc);
        bTex.colorSpace = THREE.SRGBColorSpace;
        const face = new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.6 });
        const barrier = new THREE.Group();
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 0.02), [rust, rust, rust, rust, face, face]);
        board.position.y = 0.32;
        board.castShadow = true;
        barrier.add(board);
        for (const sx of [-0.34, 0.34])
          for (const sz of [-0.07, 0.07]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.4, 0.025), wood);
            leg.position.set(sx, 0.19, sz);
            leg.rotation.x = sz > 0 ? -0.25 : 0.25;
            barrier.add(leg);
          }
        barrier.position.set(p.x + 0.3, 0, p.z - TILE * 0.36);
        barrier.rotation.y = -0.2;
        group.add(barrier);
        const coneMat = new THREE.MeshStandardMaterial({ color: 0xf06a1f, roughness: 0.55 });
        const band = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
        for (const [dx, dz] of [[1.45, 0.25], [0.25, 1.5], [1.55, 1.45]] as const) {
          const c = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.28, 14), coneMat);
          c.position.set(corner.x + dx, 0.16, corner.z + dz);
          c.castShadow = true;
          group.add(c);
          const base = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.025, 0.19), coneMat);
          base.position.set(corner.x + dx, 0.012, corner.z + dz);
          group.add(base);
          const b = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.06, 0.05, 14), band);
          b.position.set(corner.x + dx, 0.17, corner.z + dz);
          group.add(b);
        }
      } else {
        // Gorge rim: loose rocks along the edge.
        for (let i = 0; i < 4; i++) {
          const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.08 + (i % 2) * 0.05, 0), rockMat);
          m.position.set(p.x - TILE * 0.4 + i * TILE * 0.27, 0.05, p.z + (i % 2 ? 1 : -1) * TILE * 0.56);
          m.castShadow = true;
          group.add(m);
        }
      }
    }
  return (t) => {
    for (const a of anims) a(t);
  };
}

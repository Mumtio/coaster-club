// Procedural textures — every asset is generated at runtime (no external files).
import * as THREE from 'three';

function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvas(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) throw new Error('2d context unavailable');
  return { c, g };
}

function tex(c: HTMLCanvasElement, repeat = 1, color = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Painted steel with a light rust patina (cosmetic, never damage). */
export function steelTexture(base = '#9b3a2a', size = 256) {
  const { c, g } = canvas(size);
  const r = rand(7);
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  // Paint variation
  for (let i = 0; i < 900; i++) {
    const x = r() * size;
    const y = r() * size;
    const s = 2 + r() * 10;
    g.fillStyle = `rgba(${r() > 0.5 ? '255,220,200' : '40,10,5'},${0.03 + r() * 0.05})`;
    g.fillRect(x, y, s * 3, s);
  }
  // Rust patina blotches
  for (let i = 0; i < 70; i++) {
    const x = r() * size;
    const y = r() * size;
    const rad = 3 + r() * 16;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(120,62,28,${0.35 + r() * 0.3})`);
    grd.addColorStop(1, 'rgba(120,62,28,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // Chipped paint flecks
  for (let i = 0; i < 160; i++) {
    g.fillStyle = `rgba(70,60,55,${0.4 + r() * 0.4})`;
    g.fillRect(r() * size, r() * size, 1 + r() * 2, 1 + r() * 2);
  }
  return tex(c, 1);
}

export function grassTexture(size = 512) {
  const { c, g } = canvas(size);
  const r = rand(3);
  g.fillStyle = '#6f8f4e';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 9000; i++) {
    const x = r() * size;
    const y = r() * size;
    const l = 40 + r() * 30;
    g.fillStyle = `hsla(${78 + r() * 30}, ${30 + r() * 25}%, ${l}%, ${0.18 + r() * 0.25})`;
    g.fillRect(x, y, 1 + r() * 2, 2 + r() * 4);
  }
  for (let i = 0; i < 60; i++) {
    const x = r() * size;
    const y = r() * size;
    const rad = 20 + r() * 60;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(${r() > 0.5 ? '160,170,90' : '50,80,40'},0.16)`);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return tex(c, 6);
}

export function woodTexture(size = 256) {
  const { c, g } = canvas(size);
  const r = rand(11);
  g.fillStyle = '#6b4a32';
  g.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 2) {
    g.fillStyle = `rgba(${r() > 0.5 ? '30,18,10' : '150,110,75'},${0.08 + r() * 0.12})`;
    g.fillRect(0, y, size, 1 + r() * 2);
  }
  for (let x = 0; x < size; x += 32) {
    g.fillStyle = 'rgba(25,15,8,0.55)';
    g.fillRect(x, 0, 2, size);
  }
  return tex(c, 1);
}

export function stoneTexture(size = 256) {
  const { c, g } = canvas(size);
  const r = rand(19);
  g.fillStyle = '#9a958a';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 4000; i++) {
    const v = 110 + r() * 80;
    g.fillStyle = `rgba(${v},${v - 4},${v - 12},0.25)`;
    g.fillRect(r() * size, r() * size, 1 + r() * 3, 1 + r() * 3);
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(80,110,60,${0.08 + r() * 0.12})`;
    const x = r() * size;
    const y = r() * size;
    g.beginPath();
    g.arc(x, y, 4 + r() * 14, 0, Math.PI * 2);
    g.fill();
  }
  return tex(c, 1);
}

/** Sky dome gradient for a mood. */
export function skyTexture(top: string, mid: string, bottom: string) {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, top);
  grd.addColorStop(0.55, mid);
  grd.addColorStop(1, bottom);
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Rounded piece badge with a glyph, used as a floor decal for legibility. */
export function badgeTexture(letter: string, color: string) {
  const { c, g } = canvas(128);
  g.clearRect(0, 0, 128, 128);
  const r = 26;
  g.fillStyle = color;
  g.globalAlpha = 0.92;
  g.beginPath();
  g.moveTo(10 + r, 10);
  g.arcTo(118, 10, 118, 118, r);
  g.arcTo(118, 118, 10, 118, r);
  g.arcTo(10, 118, 10, 10, r);
  g.arcTo(10, 10, 118, 10, r);
  g.fill();
  g.globalAlpha = 1;
  g.strokeStyle = 'rgba(255,250,240,0.9)';
  g.lineWidth = 5;
  g.stroke();
  g.fillStyle = '#fffaf0';
  g.font = '800 64px Inter, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft round glow sprite. */
export function glowTexture(color = '255,214,150') {
  const { c, g } = canvas(64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, `rgba(${color},1)`);
  grd.addColorStop(0.3, `rgba(${color},0.5)`);
  grd.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Striped canvas for tents / umbrellas. */
export function stripeTexture(a: string, b: string, n = 12) {
  const { c, g } = canvas(256);
  const w = 256 / n;
  for (let i = 0; i < n; i++) {
    g.fillStyle = i % 2 ? a : b;
    g.fillRect(i * w, 0, w, 256);
  }
  return tex(c, 1);
}

export function faceTexture(look: { skin: string }, mood: 'happy' | 'neutral' | 'nervous') {
  const { c, g } = canvas(128);
  g.fillStyle = look.skin;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#1d1410';
  // eyes
  const eyeY = mood === 'nervous' ? 56 : 58;
  for (const ex of [44, 84]) {
    g.beginPath();
    if (mood === 'happy') {
      g.lineWidth = 6;
      g.strokeStyle = '#1d1410';
      g.arc(ex, eyeY + 4, 9, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
    } else {
      g.arc(ex, eyeY, mood === 'nervous' ? 8 : 6, 0, Math.PI * 2);
      g.fill();
    }
  }
  // cheeks
  g.fillStyle = 'rgba(220,90,80,0.25)';
  g.beginPath();
  g.arc(32, 80, 10, 0, Math.PI * 2);
  g.arc(96, 80, 10, 0, Math.PI * 2);
  g.fill();
  // mouth
  g.strokeStyle = '#3a1712';
  g.fillStyle = '#5a1f17';
  g.lineWidth = 6;
  g.beginPath();
  if (mood === 'happy') {
    g.arc(64, 78, 20, 0.1 * Math.PI, 0.9 * Math.PI);
    g.closePath();
    g.fill();
  } else if (mood === 'neutral') {
    g.moveTo(50, 90);
    g.lineTo(78, 90);
    g.stroke();
  } else {
    g.ellipse(64, 94, 9, 12, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

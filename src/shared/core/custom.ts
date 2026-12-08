// Player-made parks: a compact, URL-safe code and strict validation.
// A park is only valid with a witness route that completes it, so every
// shared park is solvable. Used by the browser and by the server.
import { RIDERS } from './riders';
import { decodeRoute, encodeRoute } from './codec';
import { decodeDraw } from './draw';
import { simulateDraw } from './drawSim';
import type { BuildPiece, Challenge, Inventory } from './types';

export const CUSTOM_LIMITS = { minW: 5, maxW: 8, minH: 4, maxH: 6, minBudget: 60, maxBudget: 300 };
const MOODS = ['day', 'golden', 'sunset', 'festival', 'night'] as const;
const LEGAL = /^[.~#t=^!gwv]+$/;
const PIECE_KEYS: BuildPiece[] = ['lift', 'drop', 'loop', 'scenic', 'brake'];

type Wire = {
  n: string; // name
  m: (typeof MOODS)[number];
  b: 'park' | 'canyon';
  t: string[]; // terrain rows
  s: [number, number]; // station
  v: [number, number][]; // viewpoints
  c: number; // budget
  i: number[]; // inventory: lift, drop, loop, scenic, brake
  r: string[]; // rider ids
  w: string; // witness route code (tile game, kept for old links)
  o: [number, number, number][]; // checkpoint orbs: x·4, z·4, h·4
  d: string; // drawn witness: a clean ride through every orb
};

const b64 = {
  enc(s: string): string {
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(s: string): string | null {
    try {
      const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
      return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } catch {
      return null;
    }
  },
};

/** FNV-1a hash: a short, stable id for a park code. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export const cleanName = (s: string): string =>
  s.replace(/[^\p{L}\p{N} '’!&.,-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'My Park';

export function encodePark(ch: Challenge): string {
  const inv = ch.inventory;
  const w: Wire = {
    n: cleanName(ch.name),
    m: ch.mood,
    b: ch.biome ?? 'park',
    t: ch.terrain.rows,
    s: [ch.station.x, ch.station.y],
    v: ch.vistas.map((v) => [v.x, v.y]),
    c: ch.budget,
    i: PIECE_KEYS.map((k) => inv[k] ?? 0),
    r: ch.riders.map((r) => r.id),
    w: encodeRoute(ch.witness),
    o: (ch.orbs ?? []).map((o) => [Math.round(o.x * 4), Math.round(o.z * 4), Math.round(o.h * 4)]),
    d: ch.drawWitness ?? '',
  };
  return b64.enc(JSON.stringify(w));
}

const int = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null;

/**
 * Decode and validate a park code. Returns null for anything malformed,
 * out of bounds, or unsolvable (the witness must complete the park).
 */
export function decodePark(code: string, opts: { requireWitness?: boolean } = {}): Challenge | null {
  if (typeof code !== 'string' || code.length > 1500) return null;
  const json = b64.dec(code);
  if (!json) return null;
  let w: Partial<Wire>;
  try {
    w = JSON.parse(json) as Partial<Wire>;
  } catch {
    return null;
  }
  const L = CUSTOM_LIMITS;
  const rows = w.t;
  if (!Array.isArray(rows) || rows.length < L.minH || rows.length > L.maxH) return null;
  const width = typeof rows[0] === 'string' ? rows[0].length : 0;
  if (width < L.minW || width > L.maxW) return null;
  if (!rows.every((r) => typeof r === 'string' && r.length === width && LEGAL.test(r))) return null;
  const height = rows.length;
  const sx = int(w.s?.[0], 1, width - 2);
  const sy = int(w.s?.[1], 0, height - 1);
  if (sx === null || sy === null) return null;
  if (rows[sy]![sx] !== '.') return null;
  if (!Array.isArray(w.v) || w.v.length > 4) return null;
  const vistas = [];
  for (const p of w.v) {
    const x = int(p?.[0], 0, width - 1);
    const y = int(p?.[1], 0, height - 1);
    if (x === null || y === null) return null;
    vistas.push({ x, y });
  }
  const budget = int(w.c, L.minBudget, L.maxBudget);
  if (budget === null) return null;
  if (!Array.isArray(w.i) || w.i.length !== PIECE_KEYS.length) return null;
  const inventory: Inventory = {};
  for (let k = 0; k < PIECE_KEYS.length; k++) {
    const n = int(w.i[k], 0, 4);
    if (n === null) return null;
    inventory[PIECE_KEYS[k]!] = n;
  }
  if (!Array.isArray(w.r) || w.r.length !== 3 || new Set(w.r).size !== 3) return null;
  const riders = w.r.map((id) => (RIDERS as Record<string, Challenge['riders'][number]>)[id as string]);
  if (riders.some((r) => !r)) return null;
  const mood = MOODS.includes(w.m as (typeof MOODS)[number]) ? (w.m as Challenge['mood']) : null;
  if (!mood) return null;
  const biome = w.b === 'canyon' ? 'canyon' : 'park';
  const name = cleanName(typeof w.n === 'string' ? w.n : '');
  const witness = typeof w.w === 'string' ? decodeRoute(w.w) : null;
  if (!Array.isArray(w.o) || w.o.length < 1 || w.o.length > 6) return null;
  const orbs = [];
  for (const o of w.o) {
    const x = int(o?.[0], 0, (width - 1) * 4);
    const z = int(o?.[1], 0, (height - 1) * 4);
    const h = int(o?.[2], 0, 16);
    if (x === null || z === null || h === null) return null;
    orbs.push({ x: x / 4, z: z / 4, h: h / 4 });
  }
  const drawn = typeof w.d === 'string' ? decodeDraw(w.d) : null;
  const ch: Challenge = {
    id: `custom-${hash(code)}`,
    number: 0,
    name,
    tagline: 'A park built by a player. Can you beat it?',
    mood,
    biome,
    terrain: { width, height, rows: rows.slice() },
    station: { x: sx, y: sy },
    vistas,
    budget,
    inventory,
    limits: { maxHeight: 2, maxApproachSpeed: 2, minTiles: 8 },
    riders: riders as Challenge['riders'],
    witness: witness ?? [],
    orbs,
    drawWitness: typeof w.d === 'string' ? w.d : '',
  };
  if (opts.requireWitness !== false) {
    if (!drawn || !simulateDraw(ch, drawn).ok) return null;
  }
  return ch;
}

/** A blank park to start editing from. */
export function blankPark(from?: Challenge): Challenge {
  const base = from ?? null;
  return {
    id: 'custom-edit',
    number: 0,
    name: 'My Park',
    tagline: 'A park built by a player. Can you beat it?',
    mood: base?.mood ?? 'day',
    biome: base?.biome ?? 'park',
    terrain: base ? { ...base.terrain, rows: base.terrain.rows.slice() } : { width: 7, height: 5, rows: ['.......', '.......', '.......', '.......', '.......'] },
    station: base ? { ...base.station } : { x: 2, y: 1 },
    vistas: base ? base.vistas.map((v) => ({ ...v })) : [],
    budget: base?.budget ?? 180,
    inventory: { lift: 2, drop: 2, loop: 2, scenic: 2, brake: 2 },
    limits: { maxHeight: 2, maxApproachSpeed: 2, minTiles: 8 },
    riders: base ? base.riders.slice() : [RIDERS.maya, RIDERS.noah, RIDERS.iris],
    witness: [],
    orbs: base?.orbs ? base.orbs.map((o) => ({ ...o })) : [],
  };
}

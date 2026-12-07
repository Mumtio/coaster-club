import { RIDERS, RIDER_POOL } from './riders';
import { decodeRoute } from './codec';
import type { Challenge, Dir, Route, BuildPiece } from './types';

// Terrain legend: '.' grass  '~' water  '#' rocks  't' old tree  '=' bridge (buildable water)  '^' hill (track must be raised)

const P = (x: number, y: number, type: BuildPiece, rot: Dir) => ({ x, y, type, rot });

const W = (s: string): Route => decodeRoute(s) ?? [];

const STD_INV = { lift: 2, drop: 2, loop: 2, scenic: 3, brake: 2 };
const STD_LIMITS = { maxHeight: 2, maxApproachSpeed: 2, minTiles: 8 };

export const CHALLENGES: Challenge[] = [
  {
    id: 'river-run',
    number: 1,
    name: 'River Run',
    tagline: 'Three riders, three very different ideas of fun.',
    mood: 'golden',
    terrain: { width: 7, height: 5, rows: ['t.....t', '.......', '.......', '.......', '~~~~~~~'] },
    station: { x: 2, y: 1 },
    vistas: [{ x: 3, y: 4 }],
    budget: 160,
    inventory: STD_INV,
    limits: STD_LIMITS,
    riders: [RIDERS.maya, RIDERS.noah, RIDERS.iris],
    witness: [
      P(3, 1, 'lift', 1),
      P(4, 1, 'straight', 1),
      P(5, 1, 'turn', 2),
      P(5, 2, 'drop', 2),
      P(5, 3, 'turn', 3),
      P(4, 3, 'loop', 3),
      P(3, 3, 'scenic', 1),
      P(2, 3, 'brake', 1),
      P(1, 3, 'turn', 0),
      P(1, 2, 'straight', 0),
      P(1, 1, 'turn', 1),
    ],
  },
  {
    id: 'sunset-sprint',
    number: 2,
    name: 'Sunset Sprint',
    tagline: 'Fewer coins, a hungry rider, and one last light.',
    mood: 'sunset',
    terrain: { width: 7, height: 5, rows: ['t.....t', '.......', '...t...', '.......', '~~~~~~~'] },
    station: { x: 2, y: 1 },
    vistas: [{ x: 5, y: 4 }],
    budget: 120,
    inventory: { lift: 1, drop: 1, loop: 1, scenic: 2, brake: 1 },
    limits: STD_LIMITS,
    riders: [RIDERS.priya, RIDERS.maya, RIDERS.june],
    witness: W('10T120B330D340T211T031C141T3'),
  },
  {
    id: 'hilltop-picnic',
    number: 3,
    name: 'Hilltop Picnic',
    tagline: 'Rise over the picnic hill without rattling anyone.',
    mood: 'day',
    terrain: { width: 7, height: 5, rows: ['.......', '.......', '...^^..', '..t....', '~~~~~~~'] },
    station: { x: 1, y: 1 },
    vistas: [{ x: 3, y: 0 }, { x: 4, y: 4 }],
    budget: 175,
    inventory: { lift: 2, drop: 2, loop: 1, scenic: 3, brake: 2 },
    limits: STD_LIMITS,
    riders: [RIDERS.sam, RIDERS.maya, RIDERS.noah],
    witness: W('00T110B320V330L340V350T201T021F131C141D151T3'),
  },
  {
    id: 'bridge-festival',
    number: 4,
    name: 'Bridge Festival',
    tagline: 'Cross the river only where the festival bridges stand.',
    mood: 'festival',
    terrain: { width: 7, height: 5, rows: ['.......', '=~~~~~=', '.......', '.......', '..t.t..'] },
    station: { x: 2, y: 0 },
    vistas: [{ x: 3, y: 1 }],
    budget: 185,
    inventory: STD_INV,
    limits: STD_LIMITS,
    riders: [RIDERS.iris, RIDERS.theo, RIDERS.noah],
    witness: W('00T110F130F140F150F160T201F061C202T012B322D332V342D352C362T3'),
  },
  {
    id: 'loop-lovers',
    number: 5,
    name: 'Loop Lovers',
    tagline: 'Two thrill seekers who disagree, and one calm friend.',
    mood: 'day',
    terrain: { width: 7, height: 5, rows: ['.......', '.......', '.......', 't.....t', '~~~~~~~'] },
    station: { x: 2, y: 1 },
    vistas: [{ x: 3, y: 4 }],
    budget: 210,
    inventory: STD_INV,
    limits: STD_LIMITS,
    riders: [RIDERS.ben, RIDERS.theo, RIDERS.noah],
    witness: W('00T110L320D330C340D350C360T201T011L131F141F151F161T3'),
  },
  {
    id: 'lantern-night',
    number: 6,
    name: 'Lantern Night',
    tagline: 'A narrow lantern walk. Speed is capped at 4 tonight.',
    mood: 'night',
    terrain: { width: 7, height: 4, rows: ['.......', '.......', '.......', '~~~~~~~'] },
    station: { x: 2, y: 0 },
    vistas: [{ x: 4, y: 3 }],
    budget: 165,
    inventory: STD_INV,
    limits: { ...STD_LIMITS, maxSpeed: 4 },
    riders: [RIDERS.kai, RIDERS.june, RIDERS.maya],
    witness: W('10T130C140C150T211B051D212T022D332B342V352T3'),
  },
  {
    id: 'all-together',
    number: 7,
    name: 'All Together',
    tagline: 'A short inventory and everyone wants something.',
    mood: 'golden',
    terrain: { width: 7, height: 5, rows: ['......t', '.......', '.t.....', '.......', '~~~~~~~'] },
    station: { x: 2, y: 1 },
    vistas: [{ x: 4, y: 4 }],
    budget: 150,
    inventory: { lift: 1, drop: 1, loop: 1, scenic: 2, brake: 1 },
    limits: STD_LIMITS,
    riders: [RIDERS.iris, RIDERS.priya, RIDERS.maya],
    witness: W('01T111B131F141F151T202D052F203T013C323F333F343V353T3'),
  },
];

/** Day #001 is 2026-12-08 (UTC). */
export const EPOCH_UTC = Date.UTC(2026, 11, 8);
const DAY_MS = 86_400_000;

export const utcDateString = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export function dayNumberFor(ms: number): number {
  return Math.max(1, Math.floor((ms - EPOCH_UTC) / DAY_MS) + 1);
}

/** Small deterministic PRNG (mulberry32) for daily remixes. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Challenge for a day number. Days 1–7 are hand-authored. Later days remix a
 * hand-authored park (same map, inventory and verified witness route — so the
 * day is always solvable) with a fresh trio of riders.
 */
export function challengeForDay(day: number): Challenge {
  const n = Math.max(1, Math.floor(day));
  const base = CHALLENGES[(n - 1) % CHALLENGES.length];
  if (!base) throw new Error('no challenges');
  if (n <= CHALLENGES.length) return base;
  const r = rng(n * 2654435761);
  const pool = [...RIDER_POOL];
  const riders = [];
  for (let i = 0; i < 3; i++) {
    const idx = Math.floor(r() * pool.length);
    riders.push(pool.splice(idx, 1)[0]!);
  }
  return {
    ...base,
    id: `${base.id}-r${n}`,
    number: n,
    name: `${base.name} Remix`,
    riders,
  };
}

export function challengeById(id: string): Challenge | null {
  const direct = CHALLENGES.find((c) => c.id === id);
  if (direct) return direct;
  const m = /-r(\d+)$/.exec(id);
  if (m) {
    const c = challengeForDay(Number(m[1]));
    return c.id === id ? c : null;
  }
  return null;
}

/** The public view of a challenge: the witness route stays on the server. */
export function publicChallenge(ch: Challenge): Challenge {
  return { ...ch, witness: [] as Route };
}

export const challengeLabel = (ch: Challenge): string =>
  `${ch.name} #${String(ch.number).padStart(3, '0')}`;

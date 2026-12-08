import { RIDERS, RIDER_POOL } from './riders';
import { decodeRoute } from './codec';
import type { Challenge, Dir, Route, BuildPiece } from './types';
import { DRAW_PARKS } from './drawParks';

// Terrain legend: '.' grass  '~' water  '#' rocks  't' old tree  '=' bridge (buildable water)  '^' hill (track must be raised)

const P = (x: number, y: number, type: BuildPiece, rot: Dir) => ({ x, y, type, rot });

const W = (s: string): Route => decodeRoute(s) ?? [];

/** Stamp hazard cells onto terrain rows: [x, y, legend char]. */
const HZ = (rows: string[], cells: [number, number, '!' | 'g' | 'w' | 'v'][]): string[] => {
  const out = rows.map((r) => [...r]);
  for (const [x, y, c] of cells) if (out[y]) out[y]![x] = c;
  return out.map((r) => r.join(''));
};

const STD_INV = { lift: 2, drop: 2, loop: 2, scenic: 3, brake: 2 };
const STD_LIMITS = { maxHeight: 2, maxApproachSpeed: 2, minTiles: 8 };

export const CHALLENGES: Challenge[] = [
  {
    id: 'river-run',
    number: 1,
    name: 'River Run',
    tagline: 'Three riders, three very different ideas of fun.',
    mood: 'golden',
    terrain: { width: 7, height: 5, rows: HZ(['t.....t', '.......', '.......', '.......', '~~~~~~~'], [[4, 0, '!']]) },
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
    terrain: { width: 7, height: 5, rows: HZ(['t.....t', '.......', '...t...', '.......', '~~~~~~~'], [[5, 2, 'w']]) },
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
    terrain: { width: 7, height: 5, rows: HZ(['.......', '.......', '...^^..', '..t....', '~~~~~~~'], [[5, 2, '!'], [1, 3, 'g']]) },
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
    terrain: { width: 7, height: 5, rows: HZ(['.......', '=~~~~~=', '.......', '.......', '..t.t..'], [[2, 3, '!'], [4, 3, 'w']]) },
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
    terrain: { width: 7, height: 5, rows: HZ(['.......', '.......', '.......', 't.....t', '~~~~~~~'], [[1, 2, 'g'], [5, 2, '!'], [3, 3, 'w']]) },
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
    terrain: { width: 7, height: 4, rows: HZ(['.......', '.......', '.......', '~~~~~~~'], [[3, 1, 'w'], [0, 0, '!']]) },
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
    terrain: { width: 7, height: 5, rows: HZ(['......t', '.......', '.t.....', '.......', '~~~~~~~'], [[2, 0, '!'], [4, 0, 'g'], [3, 2, 'w']]) },
    station: { x: 2, y: 1 },
    vistas: [{ x: 4, y: 4 }],
    budget: 150,
    inventory: { lift: 1, drop: 1, loop: 1, scenic: 2, brake: 1 },
    limits: STD_LIMITS,
    riders: [RIDERS.iris, RIDERS.priya, RIDERS.maya],
    witness: W('01T111B131F141F151T202D052F203T013C323F333F343V353T3'),
  },
  {
    id: 'red-rock-gorge',
    number: 8,
    name: 'Red Rock Gorge',
    tagline: 'A gorge splits the park. Bridge it twice, mind the rocks.',
    mood: 'day',
    biome: 'canyon',
    terrain: { width: 7, height: 5, rows: ['#..g...', '.......', '......!', 'vvvvv..', '#.....#'] },
    station: { x: 2, y: 1 },
    vistas: [{ x: 3, y: 4 }],
    budget: 200,
    inventory: { lift: 2, drop: 2, loop: 1, scenic: 2, brake: 2 },
    limits: STD_LIMITS,
    riders: [RIDERS.zara, RIDERS.ada, RIDERS.felix],
    witness: W('01T111B131C141C151T202D052F203T013B323D333V343F353T3'),
  },
  {
    id: 'dust-devil-mesa',
    number: 9,
    name: 'Dust Devil Mesa',
    tagline: 'Gusts on the flats, a mesa in the middle, and riders who want it all.',
    mood: 'sunset',
    biome: 'canyon',
    terrain: { width: 7, height: 5, rows: ['..g....', '.....^.', '.v..^^.', '.v.!...', '#v#..g#'] },
    station: { x: 2, y: 1 },
    vistas: [{ x: 6, y: 0 }],
    budget: 200,
    inventory: { lift: 2, drop: 2, loop: 1, scenic: 2, brake: 2 },
    limits: STD_LIMITS,
    riders: [RIDERS.rafa, RIDERS.nia, RIDERS.omar],
    witness: W('40T150F160T201T111B131F141T361C202D012T122F332F342F352F362T303T013T3'),
  },
  {
    id: 'willow-bend',
    number: 10,
    name: 'Willow Bend',
    tagline: 'A pond in the middle and three riders who want to circle it.',
    mood: 'golden',
    terrain: { width: 7, height: 5, rows: HZ(['t......', '..~~~..', '..~~~..', '.......', 't.....t'], [[1, 3, 'g'], [6, 2, 'w']]) },
    station: { x: 2, y: 0 },
    vistas: [{ x: 4, y: 2 }],
    budget: 170,
    inventory: STD_INV,
    limits: STD_LIMITS,
    riders: [RIDERS.hana, RIDERS.iris, RIDERS.priya],
    witness: W('10T130F140C150T211F051C212F052D213T023B333D343V353T3'),
  },
  {
    id: 'twin-peaks',
    number: 11,
    name: 'Twin Peaks',
    tagline: 'Two hills, plenty of lifts, and one rider who hates heights.',
    mood: 'day',
    terrain: { width: 7, height: 5, rows: ['.......', '.^...^.', '.^...^.', '.......', '~~~~~~~'] },
    station: { x: 3, y: 0 },
    vistas: [{ x: 3, y: 4 }],
    budget: 200,
    inventory: { lift: 3, drop: 3, loop: 1, scenic: 2, brake: 2 },
    limits: STD_LIMITS,
    riders: [RIDERS.finn, RIDERS.june, RIDERS.lena],
    witness: W('20T140F150F160T221B061F222D062F223T033C343D353C363T3'),
  },
  {
    id: 'festival-square',
    number: 12,
    name: 'Festival Square',
    tagline: 'Wind round the fountain. Mind the worn rails by the stalls.',
    mood: 'festival',
    terrain: { width: 7, height: 5, rows: HZ(['..t.t..', '.......', '...#...', '.......', '=~~~~~='], [[1, 1, 'w'], [5, 3, '!']]) },
    station: { x: 2, y: 1 },
    vistas: [{ x: 3, y: 2 }],
    budget: 175,
    inventory: STD_INV,
    limits: STD_LIMITS,
    riders: [RIDERS.aisha, RIDERS.theo, RIDERS.ravi],
    witness: W('00T110T201B011T031F141T202D042C203T013D323C333V343T3'),
  },
  {
    id: 'moonlit-marsh',
    number: 13,
    name: 'Moonlit Marsh',
    tagline: 'Two views over the marsh. Speed is capped at 4 tonight.',
    mood: 'night',
    terrain: { width: 7, height: 4, rows: ['~......', '~..t...', '~......', '~~~~~~~'] },
    station: { x: 2, y: 0 },
    vistas: [{ x: 0, y: 1 }, { x: 5, y: 3 }],
    budget: 170,
    inventory: STD_INV,
    limits: { ...STD_LIMITS, maxSpeed: 4 },
    riders: [RIDERS.gus, RIDERS.kai, RIDERS.yuki],
    witness: W('10T130C140D150F160T211V061F212T022B332F342F352V362T3'),
  },
  {
    id: 'coyote-canyon',
    number: 14,
    name: 'Coyote Canyon',
    tagline: 'A gorge, a mesa and falling rocks. Some riders want all three.',
    mood: 'sunset',
    biome: 'canyon',
    terrain: { width: 7, height: 5, rows: ['#......', '.......', '.vvv.^.', '.......', '#..!..#'] },
    station: { x: 2, y: 0 },
    vistas: [{ x: 6, y: 4 }],
    budget: 210,
    inventory: { lift: 2, drop: 2, loop: 2, scenic: 2, brake: 2 },
    limits: STD_LIMITS,
    riders: [RIDERS.dax, RIDERS.ada, RIDERS.tomas],
    witness: W('10T130F140F150F160T211T021B331D341T261F222T132B142T362F223T033D343C353C363T3'),
  },
  {
    id: 'harbor-lights',
    number: 15,
    name: 'Harbor Lights',
    tagline: 'A speed fan and two careful riders share the harbor front.',
    mood: 'sunset',
    terrain: { width: 7, height: 5, rows: HZ(['.......', '.t...t.', '.......', '.......', '~~=~~~~'], [[3, 0, 'g']]) },
    station: { x: 2, y: 0 },
    vistas: [{ x: 3, y: 4 }],
    budget: 190,
    inventory: STD_INV,
    limits: STD_LIMITS,
    riders: [RIDERS.luca, RIDERS.theo, RIDERS.noah],
    witness: W('00T110B130F140F150F160T201D061F202T012C322D332C342F352F362T3'),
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
 * Challenge for a day number. Days 1–15 are hand-authored. Later days remix a
 * hand-authored park (same map, inventory and verified witness route — so the
 * day is always solvable) with a fresh trio of riders.
 */
/** Parks with a proven drawn circuit, each with its checkpoint orbs. */
export const DRAW_CHALLENGES: Challenge[] = CHALLENGES.filter((c) => DRAW_PARKS[c.id]).map((c, i) => ({
  ...c,
  number: i + 1,
  orbs: DRAW_PARKS[c.id]!.orbs,
  drawWitness: DRAW_PARKS[c.id]!.witness,
}));

export function challengeForDay(day: number): Challenge {
  const n = Math.max(1, Math.floor(day));
  const base = DRAW_CHALLENGES[(n - 1) % DRAW_CHALLENGES.length];
  if (!base) throw new Error('no challenges');
  if (n <= DRAW_CHALLENGES.length) return base;
  const r = rng(n * 2654435761);
  // Riders who want hazards only visit parks that have enough of them.
  const hazardCells = base.terrain.rows.join('').replace(/[^!gwv]/g, '').length;
  const pool = RIDER_POOL.filter((rd) => rd.wishes.every((wi) => wi.metric !== 'hazards' || hazardCells >= wi.value + 1));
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
  const direct = DRAW_CHALLENGES.find((c) => c.id === id);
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
  const { drawWitness: _w, ...rest } = ch;
  return { ...rest, witness: [] as Route };
}

export const challengeLabel = (ch: Challenge): string =>
  ch.number > 0 ? `${ch.name} #${String(ch.number).padStart(3, '0')}` : ch.name;

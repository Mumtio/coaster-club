// Coaster Club — shared, deterministic game model.
// Pure data + pure functions only. Used by the browser and by the server.

export const RULES_VERSION = 3;

/** 0 = north (−y), 1 = east (+x), 2 = south (+y), 3 = west (−x). */
export type Dir = 0 | 1 | 2 | 3;

export type PieceType =
  | 'station'
  | 'straight'
  | 'turn'
  | 'lift'
  | 'drop'
  | 'loop'
  | 'scenic'
  | 'brake';

export type BuildPiece = Exclude<PieceType, 'station'>;

export type PlacedPiece = {
  x: number;
  y: number;
  type: BuildPiece;
  /** 0..3. Meaning depends on the piece (see pieces.ts). */
  rot: Dir;
};

export type Route = PlacedPiece[];

export type CellKind =
  | 'grass'
  | 'water'
  | 'rock'
  | 'tree'
  | 'bridge'
  | 'hill'
  /** Falling rocks: pass at speed 3+ or the train is hit. */
  | 'rockfall'
  /** Strong gusts: track must stay at ground level. */
  | 'gust'
  /** Worn rails: cross at speed 2 or less or a rail snaps. */
  | 'worn'
  /** A gorge: track must be raised (level 1+) to span it. */
  | 'chasm';

export type Terrain = {
  width: number;
  height: number;
  /** Row-major string rows, one char per cell. See terrainLegend in challenges.ts. */
  rows: string[];
};

export type Metric =
  | 'loops'
  | 'drops'
  | 'lifts'
  | 'turns'
  | 'brakes'
  | 'vistas'
  | 'peakSpeed'
  | 'maxHeight'
  | 'length'
  | 'approachSpeed'
  | 'cost'
  /** Hazard cells ridden through. */
  | 'hazards'
  // Drawn tracks: measured from the physics ride.
  | 'topKmh'
  | 'airtime'
  | 'peakG'
  | 'sideG'
  | 'height'
  | 'trackLen'
  | 'views';

export type Op = '>=' | '<=' | '==';

export type Wish = {
  metric: Metric;
  op: Op;
  value: number;
  points: number;
  /** Short human text, e.g. "At least one loop". */
  label: string;
};

export type Rider = {
  id: string;
  name: string;
  trait: string;
  /** Short line shown on the passenger card. */
  quote: string;
  /** Visual identity for the procedurally drawn portrait. */
  look: RiderLook;
  wishes: Wish[];
};

export type RiderLook = {
  skin: string;
  hair: string;
  shirt: string;
  hairStyle: 'curly' | 'bun' | 'short' | 'long' | 'cap' | 'bob' | 'afro' | 'beanie' | 'mohawk' | 'braids' | 'bald';
  glasses?: boolean;
  beard?: boolean;
};

export type Inventory = Partial<Record<BuildPiece, number>>;

export type Limits = {
  /** Highest track level allowed (levels are integers ≥ 0). */
  maxHeight: number;
  /** Hard cap on the speed entering the station. */
  maxApproachSpeed: number;
  /** Optional challenge-wide hard speed cap. */
  maxSpeed?: number;
  /** Minimum circuit length, station included. */
  minTiles: number;
};

export type Challenge = {
  id: string;
  number: number;
  name: string;
  tagline: string;
  /** Mood used by the renderer: lighting preset. */
  mood: 'day' | 'sunset' | 'golden' | 'festival' | 'night';
  /** Landscape set the renderer builds. Defaults to the green park. */
  biome?: 'park' | 'canyon';
  terrain: Terrain;
  station: { x: number; y: number };
  /** Cells that make adjacent scenic pieces count as a vista. */
  vistas: { x: number; y: number }[];
  budget: number;
  inventory: Inventory;
  limits: Limits;
  riders: Rider[];
  /** A legal, hand-checked route. Proves the puzzle is solvable. */
  witness: Route;
  /** Drawn tracks: checkpoint orbs, in cell units (x, z) and height levels. */
  orbs?: Orb[];
  /** Drawn tracks: an encoded track that passes every orb cleanly. */
  drawWitness?: string;
};

export type Orb = { x: number; z: number; h: number };

export type TileTrace = {
  x: number;
  y: number;
  type: PieceType;
  rot: Dir;
  /** Direction of travel when entering the tile. */
  inDir: Dir;
  /** Direction of travel when leaving the tile. */
  outDir: Dir;
  hIn: number;
  hOut: number;
  speedIn: number;
  speedOut: number;
  /** For scenic pieces: whether they face a vista. */
  vista?: boolean;
};

export type RideStats = {
  loops: number;
  drops: number;
  lifts: number;
  turns: number;
  brakes: number;
  vistas: number;
  peakSpeed: number;
  maxHeight: number;
  length: number;
  approachSpeed: number;
  cost: number;
  hazards: number;
};

export type RouteError = {
  code: string;
  message: string;
  /** Offending cell, when there is one. */
  x?: number;
  y?: number;
};

export type TraceResult = {
  /** Ordered tiles from the station (inclusive) along the forward chain. */
  tiles: TileTrace[];
  closed: boolean;
  error: RouteError | null;
  /** Where the forward chain currently ends (the next cell to build on). */
  openEnd: { x: number; y: number; dir: Dir; h: number; speed: number } | null;
};

export type WishResult = { wish: Wish; met: boolean; actual: number };

export type RiderResult = {
  riderId: string;
  score: number;
  wishes: WishResult[];
};

export type Evaluation = {
  valid: boolean;
  error: RouteError | null;
  trace: TraceResult;
  stats: RideStats;
  riders: RiderResult[];
  /** 0..100, floor(0.6·mean + 0.4·min). 0 when invalid. */
  score: number;
  minRider: number;
};

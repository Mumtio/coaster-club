import {
  BRAKE_SPEED,
  DX,
  DY,
  LIFT_SPEED,
  LOOP_MIN_ENTRY,
  MAX_SPEED,
  PIECES,
  START_SPEED,
  TURN_MAX_ENTRY,
  exitDir,
} from './pieces';
import type {
  BuildPiece,
  CellKind,
  Challenge,
  Dir,
  Evaluation,
  Op,
  PlacedPiece,
  RideStats,
  RiderResult,
  Route,
  RouteError,
  TileTrace,
  TraceResult,
} from './types';

const LEGEND: Record<string, CellKind> = {
  '.': 'grass',
  '~': 'water',
  '#': 'rock',
  t: 'tree',
  '=': 'bridge',
  '^': 'hill',
  '!': 'rockfall',
  g: 'gust',
  w: 'worn',
  v: 'chasm',
};

/** Hazard cells: buildable, but each sets a physical rule the train must obey. */
export const HAZARDS = {
  rockfall: { name: 'Rockfall', rule: 'Pass at speed 3+ or the rocks hit the train.', short: 'Speed ≥ 3' },
  gust: { name: 'Gusty gap', rule: 'Keep the track at ground level here, or the wind blows the train off.', short: 'Ground level' },
  worn: { name: 'Worn rails', rule: 'Cross at speed 2 or less, or a worn rail snaps.', short: 'Speed ≤ 2' },
  chasm: { name: 'Gorge', rule: 'Raise the track to level 1+ to span the gorge.', short: 'Level ≥ 1' },
} as const;
export type HazardKind = keyof typeof HAZARDS;
export const isHazard = (k: CellKind | null): k is HazardKind => k === 'rockfall' || k === 'gust' || k === 'worn' || k === 'chasm';

export function cellKind(ch: Challenge, x: number, y: number): CellKind | null {
  if (x < 0 || y < 0 || x >= ch.terrain.width || y >= ch.terrain.height) return null;
  const row = ch.terrain.rows[y];
  const c = row ? row[x] : undefined;
  return (c && LEGEND[c]) || 'grass';
}

export const isBlocked = (k: CellKind | null): boolean =>
  k === null || k === 'water' || k === 'rock' || k === 'tree';

export const isStation = (ch: Challenge, x: number, y: number): boolean =>
  ch.station.x === x && ch.station.y === y;

export const isVistaAdjacent = (ch: Challenge, x: number, y: number): boolean =>
  ch.vistas.some((v) => Math.abs(v.x - x) + Math.abs(v.y - y) === 1);

export const key = (x: number, y: number): string => `${x},${y}`;

export function routeCost(route: Route): number {
  let c = 0;
  for (const p of route) c += PIECES[p.type].cost;
  return c;
}

export function countPieces(route: Route): Partial<Record<BuildPiece, number>> {
  const out: Partial<Record<BuildPiece, number>> = {};
  for (const p of route) out[p.type] = (out[p.type] ?? 0) + 1;
  return out;
}

/** Reason a cell cannot hold a new piece, or null if it can. */
export function placementBlocker(
  ch: Challenge,
  route: Route,
  x: number,
  y: number,
  type: BuildPiece
): string | null {
  const k = cellKind(ch, x, y);
  if (k === null) return 'Outside the park.';
  if (isStation(ch, x, y)) return 'The station is fixed.';
  if (k === 'water') return 'Water — build only on marked bridge cells.';
  if (k === 'rock') return 'Rocks block this cell.';
  if (k === 'tree') return 'A protected old tree stands here.';
  if (route.some((p) => p.x === x && p.y === y)) return 'Cell already has track.';
  const limit = ch.inventory[type];
  const used = route.filter((p) => p.type === type).length;
  if (limit !== undefined && used >= limit)
    return `No ${PIECES[type].name} pieces left (limit ${limit}).`;
  if (routeCost(route) + PIECES[type].cost > ch.budget)
    return `Over budget: needs ${PIECES[type].cost} coins.`;
  return null;
}

const err = (code: string, message: string, x?: number, y?: number): RouteError => {
  const e: RouteError = { code, message };
  if (x !== undefined) e.x = x;
  if (y !== undefined) e.y = y;
  return e;
};

/** Follow the track from the station. Deterministic, integer-only. */
export function trace(ch: Challenge, route: Route): TraceResult {
  const grid = new Map<string, PlacedPiece>();
  for (const p of route) grid.set(key(p.x, p.y), p);

  const { x: sx, y: sy } = ch.station;
  const tiles: TileTrace[] = [
    {
      x: sx,
      y: sy,
      type: 'station',
      rot: 1,
      inDir: 1,
      outDir: 1,
      hIn: 0,
      hOut: 0,
      speedIn: START_SPEED,
      speedOut: START_SPEED,
    },
  ];
  const visited = new Set<string>([key(sx, sy)]);
  let x = sx;
  let y = sy;
  let dir: Dir = 1;
  let h = 0;
  let speed = START_SPEED;
  const maxSteps = ch.terrain.width * ch.terrain.height + 1;

  for (let step = 0; step < maxSteps; step++) {
    const nx = x + (DX[dir] ?? 0);
    const ny = y + (DY[dir] ?? 0);
    if (cellKind(ch, nx, ny) === null) {
      return { tiles, closed: false, openEnd: null, error: err('edge', 'Track runs off the edge of the park.', x, y) };
    }
    if (nx === sx && ny === sy) {
      if (dir !== 1) {
        return { tiles, closed: false, openEnd: null, error: err('station-side', 'The train must enter the station from the west.', x, y) };
      }
      if (h !== 0) {
        return { tiles, closed: false, openEnd: null, error: err('station-height', 'The track must return to ground level before the station.', x, y) };
      }
      return { tiles, closed: true, openEnd: null, error: null };
    }
    const k = key(nx, ny);
    const piece = grid.get(k);
    if (!piece) {
      return { tiles, closed: false, openEnd: { x: nx, y: ny, dir, h, speed }, error: null };
    }
    if (visited.has(k)) {
      return { tiles, closed: false, openEnd: null, error: err('repeat', 'The track runs into itself here.', nx, ny) };
    }
    const out = exitDir(piece.type, piece.rot, dir);
    if (out === null) {
      const what = piece.type === 'lift' || piece.type === 'drop'
        ? `This ${PIECES[piece.type].name} faces the wrong way — rotate it.`
        : `This ${PIECES[piece.type].name} doesn't connect to the incoming track — rotate it.`;
      return { tiles, closed: false, openEnd: null, error: err('mismatch', what, nx, ny) };
    }
    let hOut = h;
    if (piece.type === 'lift') hOut = h + 1;
    if (piece.type === 'drop') hOut = h - 1;
    if (hOut > ch.limits.maxHeight) {
      return { tiles, closed: false, openEnd: null, error: err('too-high', `Track can't climb above level ${ch.limits.maxHeight}.`, nx, ny) };
    }
    if (hOut < 0) {
      return { tiles, closed: false, openEnd: null, error: err('underground', 'A Drop here would go underground — climb first.', nx, ny) };
    }
    const kind = cellKind(ch, nx, ny);
    if (isBlocked(kind)) {
      return { tiles, closed: false, openEnd: null, error: err('blocked', 'This cell is blocked.', nx, ny) };
    }
    if (kind === 'hill' && Math.min(h, hOut) < 1) {
      return { tiles, closed: false, openEnd: null, error: err('hill', 'The hill needs track raised to level 1 or higher.', nx, ny) };
    }

    let sOut = speed;
    switch (piece.type) {
      case 'turn':
        if (speed > TURN_MAX_ENTRY) {
          return { tiles, closed: false, openEnd: null, error: err('turn-fast', `Too fast for a turn (speed ${speed}, max ${TURN_MAX_ENTRY}). Brake first.`, nx, ny) };
        }
        break;
      case 'loop':
        if (speed < LOOP_MIN_ENTRY) {
          return { tiles, closed: false, openEnd: null, error: err('loop-slow', `Too slow for the loop (speed ${speed}, needs ${LOOP_MIN_ENTRY}). Add a Drop before it.`, nx, ny) };
        }
        sOut = speed - 1;
        break;
      case 'lift':
        sOut = LIFT_SPEED;
        break;
      case 'drop':
        sOut = Math.min(speed + 2, MAX_SPEED);
        break;
      case 'brake':
        sOut = Math.min(speed, BRAKE_SPEED);
        break;
      default:
        break;
    }
    // Hazard cells: fixed physical rules for today's park.
    if (kind === 'rockfall' && speed < 3) {
      return { tiles, closed: false, openEnd: null, error: err('rockfall', `Falling rocks! Pass here at speed 3+ (you have ${speed}).`, nx, ny) };
    }
    if (kind === 'gust' && Math.max(h, hOut) > 0) {
      return { tiles, closed: false, openEnd: null, error: err('gust', 'Strong gusts: track here must stay at ground level.', nx, ny) };
    }
    if (kind === 'worn' && Math.max(speed, sOut) > 2) {
      return { tiles, closed: false, openEnd: null, error: err('worn', `Worn rails snap above speed 2 (you have ${Math.max(speed, sOut)}). Brake first.`, nx, ny) };
    }
    if (kind === 'chasm' && Math.min(h, hOut) < 1) {
      return { tiles, closed: false, openEnd: null, error: err('chasm', 'A gorge: raise the track to level 1+ to span it.', nx, ny) };
    }
    if (ch.limits.maxSpeed !== undefined && sOut > ch.limits.maxSpeed) {
      return { tiles, closed: false, openEnd: null, error: err('speed-cap', `Today's park limits speed to ${ch.limits.maxSpeed}.`, nx, ny) };
    }

    const t: TileTrace = {
      x: nx,
      y: ny,
      type: piece.type,
      rot: piece.rot,
      inDir: dir,
      outDir: out,
      hIn: h,
      hOut,
      speedIn: speed,
      speedOut: sOut,
    };
    if (piece.type === 'scenic') t.vista = isVistaAdjacent(ch, nx, ny);
    tiles.push(t);
    visited.add(k);
    x = nx;
    y = ny;
    dir = out;
    h = hOut;
    speed = sOut;
  }
  return { tiles, closed: false, openEnd: null, error: err('loop-guard', 'Route is too long.') };
}

export function statsOf(trace: TraceResult, route: Route, ch?: Challenge): RideStats {
  const s: RideStats = {
    loops: 0,
    drops: 0,
    lifts: 0,
    turns: 0,
    brakes: 0,
    vistas: 0,
    peakSpeed: START_SPEED,
    maxHeight: 0,
    length: trace.tiles.length,
    approachSpeed: START_SPEED,
    cost: routeCost(route),
    hazards: 0,
  };
  for (const t of trace.tiles) {
    if (t.type === 'loop') s.loops++;
    if (t.type === 'drop') s.drops++;
    if (t.type === 'lift') s.lifts++;
    if (t.type === 'turn') s.turns++;
    if (t.type === 'brake') s.brakes++;
    if (t.type === 'scenic' && t.vista) s.vistas++;
    if (ch && isHazard(cellKind(ch, t.x, t.y))) s.hazards++;
    s.peakSpeed = Math.max(s.peakSpeed, t.speedOut);
    s.maxHeight = Math.max(s.maxHeight, t.hIn, t.hOut);
  }
  const last = trace.tiles[trace.tiles.length - 1];
  s.approachSpeed = last ? last.speedOut : START_SPEED;
  return s;
}

const cmp = (a: number, op: Op, b: number): boolean =>
  op === '>=' ? a >= b : op === '<=' ? a <= b : a === b;

export function scoreRiders(ch: Challenge, stats: RideStats): RiderResult[] {
  return ch.riders.map((r) => {
    let score = 0;
    const wishes = r.wishes.map((w) => {
      const actual = (stats as Record<string, number>)[w.metric] ?? 0;
      const met = cmp(actual, w.op, w.value);
      if (met) score += w.points;
      return { wish: w, met, actual };
    });
    return { riderId: r.id, score: Math.min(100, score), wishes };
  });
}

/** floor(0.6·mean + 0.4·min) with integer arithmetic. */
export function combineScores(scores: number[]): number {
  const n = scores.length;
  if (n === 0) return 0;
  let sum = 0;
  let min = Infinity;
  for (const s of scores) {
    sum += s;
    min = Math.min(min, s);
  }
  return Math.floor((3 * sum + 2 * n * min) / (5 * n));
}

/** Full validation + evaluation of a route against a challenge. */
export function evaluate(ch: Challenge, route: Route): Evaluation {
  let error: RouteError | null = null;

  // Static checks on every placed piece.
  const seen = new Set<string>();
  for (const p of route) {
    const k = key(p.x, p.y);
    const kind = cellKind(ch, p.x, p.y);
    if (!PIECES[p.type] || p.type === ('station' as string)) {
      error = err('piece', 'Unknown piece.', p.x, p.y);
    } else if (kind === null) {
      error = err('bounds', 'Piece outside the park.', p.x, p.y);
    } else if (isStation(ch, p.x, p.y)) {
      error = err('station', 'The station cell is fixed.', p.x, p.y);
    } else if (seen.has(k)) {
      error = err('dup', 'Two pieces share a cell.', p.x, p.y);
    } else if (isBlocked(kind)) {
      error = err('blocked', 'This cell is blocked.', p.x, p.y);
    }
    if (error) break;
    seen.add(k);
  }
  if (!error) {
    const counts = countPieces(route);
    for (const [t, n] of Object.entries(counts)) {
      const lim = ch.inventory[t as BuildPiece];
      if (lim !== undefined && (n ?? 0) > lim) {
        error = err('inventory', `Too many ${PIECES[t as BuildPiece].name} pieces (limit ${lim}).`);
        break;
      }
    }
  }
  if (!error && routeCost(route) > ch.budget) {
    error = err('budget', `Over budget: ${routeCost(route)} / ${ch.budget} coins.`);
  }

  const tr = trace(ch, route);
  if (!error && tr.error) error = tr.error;
  if (!error && !tr.closed) {
    const o = tr.openEnd;
    error = o
      ? err('open', 'The circuit is not closed — keep building back to the station.', o.x, o.y)
      : err('open', 'The circuit is not closed.');
  }
  if (!error) {
    const onTrack = new Set(tr.tiles.map((t) => key(t.x, t.y)));
    const stray = route.find((p) => !onTrack.has(key(p.x, p.y)));
    if (stray) error = err('stray', 'This piece is not part of the circuit — remove it.', stray.x, stray.y);
  }
  if (!error && tr.tiles.length < ch.limits.minTiles) {
    error = err('short', `The ride needs at least ${ch.limits.minTiles} tiles (has ${tr.tiles.length}).`);
  }
  const stats = statsOf(tr, route, ch);
  if (!error && stats.approachSpeed > ch.limits.maxApproachSpeed) {
    const last = tr.tiles[tr.tiles.length - 1];
    error = err(
      'approach',
      `Arriving too fast (speed ${stats.approachSpeed}, max ${ch.limits.maxApproachSpeed}). Add a Brake before the station.`,
      last?.x,
      last?.y
    );
  }

  const riders = scoreRiders(ch, stats);
  const valid = error === null;
  const scores = riders.map((r) => r.score);
  return {
    valid,
    error,
    trace: tr,
    stats,
    riders,
    score: valid ? combineScores(scores) : 0,
    minRider: valid ? Math.min(...scores) : 0,
  };
}

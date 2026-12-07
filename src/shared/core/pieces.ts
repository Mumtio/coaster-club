import type { BuildPiece, Dir, PieceType } from './types';

export const DX: readonly number[] = [0, 1, 0, -1];
export const DY: readonly number[] = [-1, 0, 1, 0];

export const opposite = (d: Dir): Dir => ((d + 2) % 4) as Dir;
export const rotCW = (d: Dir): Dir => ((d + 1) % 4) as Dir;
export const rotCCW = (d: Dir): Dir => ((d + 3) % 4) as Dir;

export type PieceInfo = {
  type: PieceType;
  name: string;
  letter: string;
  cost: number;
  blurb: string;
  /** Directional pieces must be entered from their "back" side. */
  directional: boolean;
};

export const PIECES: Record<PieceType, PieceInfo> = {
  station: {
    type: 'station',
    name: 'Station',
    letter: 'S',
    cost: 0,
    blurb: 'Start and finish. Faces east, at ground level.',
    directional: true,
  },
  straight: {
    type: 'straight',
    name: 'Straight',
    letter: 'F',
    cost: 8,
    blurb: 'Keeps speed and height. Shows as a crest when raised.',
    directional: false,
  },
  turn: {
    type: 'turn',
    name: 'Turn',
    letter: 'T',
    cost: 8,
    blurb: 'Turns 90°. Entry speed must be 4 or less.',
    directional: false,
  },
  lift: {
    type: 'lift',
    name: 'Climb',
    letter: 'C',
    cost: 22,
    blurb: 'Chain lift: up one level, speed set to 2.',
    directional: true,
  },
  drop: {
    type: 'drop',
    name: 'Drop',
    letter: 'D',
    cost: 18,
    blurb: 'Down one level, speed +2 (max 5).',
    directional: true,
  },
  loop: {
    type: 'loop',
    name: 'Loop',
    letter: 'L',
    cost: 35,
    blurb: 'Inversion. Needs speed 3 or more; loses 1.',
    directional: false,
  },
  scenic: {
    type: 'scenic',
    name: 'Scenic',
    letter: 'V',
    cost: 10,
    blurb: 'Counts as a vista next to a marked viewpoint.',
    directional: false,
  },
  brake: {
    type: 'brake',
    name: 'Brake',
    letter: 'B',
    cost: 12,
    blurb: 'Slows the train to speed 2.',
    directional: false,
  },
};

export const BUILD_ORDER: BuildPiece[] = [
  'straight',
  'turn',
  'lift',
  'drop',
  'loop',
  'scenic',
  'brake',
];

export const START_SPEED = 2;
export const MAX_SPEED = 5;
export const LIFT_SPEED = 2;
export const BRAKE_SPEED = 2;
export const TURN_MAX_ENTRY = 4;
export const LOOP_MIN_ENTRY = 3;

/**
 * Given the side a train enters a tile from (travel direction `inDir`),
 * return the travel direction on exit, or null if the piece does not
 * connect on that side.
 *
 * Rotation conventions:
 * - straight-like pieces (straight, scenic, brake, loop): connect sides rot and rot+2.
 *   Traversable both ways.
 * - lift / drop / station: travel heading is `rot`. Must be entered heading `rot`.
 * - turn: connects sides rot and rot+1 (a quarter curve). Traversable both ways.
 */
export function exitDir(type: PieceType, rot: Dir, inDir: Dir): Dir | null {
  switch (type) {
    case 'station':
    case 'lift':
    case 'drop':
      return inDir === rot ? rot : null;
    case 'straight':
    case 'scenic':
    case 'brake':
    case 'loop':
      return inDir === rot || inDir === opposite(rot) ? inDir : null;
    case 'turn': {
      // The tile's open sides are `rot` and `rot+1`.
      // Entering travelling `inDir` means we come in through side opposite(inDir).
      const a = rot;
      const b = rotCW(rot);
      const entrySide = opposite(inDir);
      if (entrySide === a) return b;
      if (entrySide === b) return a;
      return null;
    }
  }
}

/** Sides of the cell this piece opens on (for drawing / snapping). */
export function openSides(type: PieceType, rot: Dir): [Dir, Dir] {
  if (type === 'turn') return [rot, rotCW(rot)];
  return [opposite(rot), rot];
}

/**
 * Rotation candidates that let a piece be entered when travelling `inDir`.
 * For turns this returns both handednesses (left first is arbitrary; we
 * prefer the one that keeps the circuit inside the grid, decided by caller).
 */
export function rotationsForEntry(type: BuildPiece, inDir: Dir): Dir[] {
  if (type === 'turn') {
    const entrySide = opposite(inDir);
    // Curve sides {entrySide, entrySide+1} or {entrySide-1, entrySide}
    return [entrySide, rotCCW(entrySide)];
  }
  return [inDir];
}

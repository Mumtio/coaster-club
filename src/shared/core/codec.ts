import type { BuildPiece, Dir, Route } from './types';

const TO_CODE: Record<BuildPiece, string> = {
  straight: 'F',
  turn: 'T',
  lift: 'C',
  drop: 'D',
  loop: 'L',
  scenic: 'V',
  brake: 'B',
};
const FROM_CODE: Record<string, BuildPiece> = Object.fromEntries(
  Object.entries(TO_CODE).map(([k, v]) => [v, k as BuildPiece])
);

const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Compact, canonical encoding: 4 chars per piece, sorted by (y, x). */
export function encodeRoute(route: Route): string {
  return [...route]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((p) => `${B36[p.x]}${B36[p.y]}${TO_CODE[p.type]}${p.rot}`)
    .join('');
}

/** Strict decode. Returns null for anything malformed. */
export function decodeRoute(s: unknown, maxPieces = 64): Route | null {
  if (typeof s !== 'string' || s.length % 4 !== 0 || s.length / 4 > maxPieces) return null;
  const out: Route = [];
  for (let i = 0; i < s.length; i += 4) {
    const x = B36.indexOf(s[i] ?? '');
    const y = B36.indexOf(s[i + 1] ?? '');
    const type = FROM_CODE[s[i + 2] ?? ''];
    const rot = Number(s[i + 3]);
    if (x < 0 || y < 0 || !type || !(rot === 0 || rot === 1 || rot === 2 || rot === 3)) return null;
    out.push({ x, y, type, rot: rot as Dir });
  }
  return out;
}

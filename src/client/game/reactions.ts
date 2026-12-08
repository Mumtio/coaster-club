// What riders feel along the ride, and how to explain each wish afterwards.
import type { Challenge, Evaluation, Rider, TileTrace, WishResult } from '../../shared/core/types';
import { cellKind, isBlocked } from '../../shared/core/engine';

export type Mood = 'happy' | 'neutral' | 'nervous';
export type Reaction = { mood: Mood; text: string; icon: string };

/** Reaction of `rider` when the train enters `tile` (index i of the trace). */
export function reactionAt(rider: Rider, tile: TileTrace, i: number, tiles: TileTrace[]): Reaction | null {
  for (const w of rider.wishes) {
    switch (w.metric) {
      case 'loops':
        if (tile.type === 'loop') {
          return w.op === '>=' ? { mood: 'happy', text: 'Upside down!', icon: '🙌' } : { mood: 'nervous', text: 'Not a loop…', icon: '😬' };
        }
        break;
      case 'drops':
        if (tile.type === 'drop' && w.op === '>=') return { mood: 'happy', text: 'Here we go!', icon: '🎉' };
        break;
      case 'peakSpeed':
        if (tile.speedOut > tile.speedIn) {
          if (w.op === '>=' && tile.speedOut >= w.value) return { mood: 'happy', text: `Speed ${tile.speedOut}!`, icon: '⚡' };
          if (w.op === '<=' && tile.speedOut > w.value) return { mood: 'nervous', text: 'Too fast!', icon: '😵' };
        }
        break;
      case 'vistas':
        if (tile.type === 'scenic' && tile.vista) return { mood: 'happy', text: 'What a view!', icon: '📸' };
        break;
      case 'maxHeight': {
        const prevMax = Math.max(0, ...tiles.slice(0, i).map((t) => t.hOut));
        if (tile.hOut > prevMax) {
          if (w.op === '>=' && tile.hOut >= w.value) return { mood: 'happy', text: 'Great height!', icon: '⛰️' };
          if (w.op === '<=' && tile.hOut > w.value) return { mood: 'nervous', text: 'So high…', icon: '😬' };
        }
        break;
      }
      case 'approachSpeed':
        if (i === tiles.length - 1 && tile.speedOut <= w.value && w.op === '<=') return { mood: 'happy', text: 'Nice and calm.', icon: '😌' };
        break;
      default:
        break;
    }
  }
  return null;
}

/** Final mood from a rider's score. */
export const moodFor = (score: number): Mood => (score >= 75 ? 'happy' : score >= 50 ? 'neutral' : 'nervous');

/** Buildable cells touching a viewpoint: where a Scenic piece counts as a view. */
export function viewSpots(ch: Challenge): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const v of ch.vistas)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = v.x + dx;
      const y = v.y + dy;
      const k = cellKind(ch, x, y);
      if (k === null || isBlocked(k) || (x === ch.station.x && y === ch.station.y)) continue;
      if (!out.some((c) => c.x === x && c.y === y)) out.push({ x, y });
    }
  return out;
}

/** Cells to highlight and a hint for a wish on the results screen. */
export function explainWish(ev: Evaluation, wr: WishResult, ch?: Challenge): { cells: { x: number; y: number }[]; hint: string } {
  const tiles = ev.trace.tiles;
  const pick = (f: (t: TileTrace) => boolean) => tiles.filter(f).map((t) => ({ x: t.x, y: t.y }));
  const { wish, met, actual } = wr;
  const verb = met ? 'Got it' : 'Missed';
  switch (wish.metric) {
    case 'loops':
      return {
        cells: pick((t) => t.type === 'loop'),
        hint: met ? `${verb}: ${actual} loop${actual === 1 ? '' : 's'}.` : wish.op === '>=' ? 'Add a Loop (needs speed 3+, so Drop first).' : 'Swap the Loop for a Straight.',
      };
    case 'drops':
      return { cells: pick((t) => t.type === 'drop'), hint: met ? `${verb}: ${actual} drop(s).` : 'Climb, then add a Drop.' };
    case 'peakSpeed':
      return {
        cells: pick((t) => t.speedOut === actual),
        hint: met ? `${verb}: peak speed ${actual}.` : wish.op === '>=' ? `Peak speed was ${actual}. Each Drop adds 2.` : `Peak speed was ${actual}. Brake or use fewer Drops.`,
      };
    case 'vistas':
      if (met) return { cells: pick((t) => t.type === 'scenic' && !!t.vista), hint: `${verb}: ${actual} view${actual === 1 ? '' : 's'}.` };
      {
        const scenic = tiles.filter((t) => t.type === 'scenic').length;
        const need = wish.value - actual;
        const off = scenic - actual;
        const why = off > 0 ? (off === 1 ? "Your Scenic piece isn't touching an eye marker, so it doesn't count. " : "Your Scenic pieces aren't touching an eye marker, so they don't count. ") : '';
        return {
          cells: ch ? viewSpots(ch) : pick((t) => t.type === 'scenic'),
          hint: `${why}Build ${need === 1 ? 'a Scenic piece' : `${need} more Scenic pieces`} on a glowing cell, right beside the eye marker.`,
        };
      }
    case 'maxHeight':
      return { cells: pick((t) => t.hOut === actual && actual > 0), hint: met ? `${verb}: height ${actual}.` : `Max height was ${actual}. Each Climb raises one level.` };
    case 'length':
      return { cells: [], hint: met ? `${verb}: ${actual} tiles.` : `Route is ${actual} tiles.` };
    case 'approachSpeed':
      return { cells: tiles.length ? [{ x: tiles[tiles.length - 1]!.x, y: tiles[tiles.length - 1]!.y }] : [], hint: met ? `${verb}: arrived at speed ${actual}.` : 'Brake before the station.' };
    case 'turns':
      return { cells: pick((t) => t.type === 'turn'), hint: met ? `${verb}: ${actual} turns.` : `${actual} turns — try a more compact loop.` };
    case 'brakes':
      return { cells: pick((t) => t.type === 'brake'), hint: met ? `${verb}: ${actual} brake(s).` : `${actual} brakes — try fewer.` };
    case 'lifts':
      return { cells: pick((t) => t.type === 'lift'), hint: `${actual} climb(s).` };
    case 'cost':
      return { cells: [], hint: met ? `${verb}: cost ${actual} coins.` : `Cost ${actual} coins. Use cheaper pieces.` };
    case 'hazards':
      return { cells: [], hint: met ? `${verb}: ${actual} hazard(s) braved.` : 'Ride through a hazard cell (the striped warning cells), obeying its rule.' };
  }
  return { cells: [], hint: `${verb}: ${wish.label} (${actual}).` };
}

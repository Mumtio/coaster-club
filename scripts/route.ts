// Build a route from (x, y, type, inDir, outDir) steps, resolving rotations.
import { challengeById } from '../src/shared/core/challenges';
import { evaluate } from '../src/shared/core/engine';
import { encodeRoute } from '../src/shared/core/codec';
import { exitDir, rotationsForEntry } from '../src/shared/core/pieces';
import type { BuildPiece, Dir, Route } from '../src/shared/core/types';

const [id, spec] = process.argv.slice(2);
const ch = challengeById(id!);
if (!ch || !spec) throw new Error('usage: route.ts <id> "x,y,type,in,out;..."');
const route: Route = spec.split(';').map((s) => {
  const [x, y, type, i, o] = s.split(',');
  const inDir = Number(i) as Dir;
  const rot = rotationsForEntry(type as BuildPiece, inDir).find((r) => exitDir(type as BuildPiece, r, inDir) === Number(o));
  if (rot === undefined) throw new Error(`no rotation for ${s}`);
  return { x: Number(x), y: Number(y), type: type as BuildPiece, rot };
});
const ev = evaluate(ch, route);
console.log(ev.valid ? `score ${ev.score} [${ev.riders.map((r) => r.score).join(',')}] cost ${ev.stats.cost} len ${ev.stats.length}` : `INVALID ${ev.error?.code} ${ev.error?.message} @${ev.error?.x},${ev.error?.y}`);
console.log(encodeRoute(route));

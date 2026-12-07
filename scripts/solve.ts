// Dev tool: exhaustive-ish DFS over legal circuits for each challenge.
// Verifies solvability, reports the best score and the score spread.
// Usage: npx tsx scripts/solve.ts [challengeId] [seconds]
import { CHALLENGES } from '../src/shared/core/challenges';
import { evaluate, cellKind, isBlocked } from '../src/shared/core/engine';
import { encodeRoute } from '../src/shared/core/codec';
import { DX, DY, PIECES, exitDir, rotationsForEntry, BUILD_ORDER } from '../src/shared/core/pieces';
import type { Challenge, Dir, Route, BuildPiece } from '../src/shared/core/types';

const only = process.argv[2];
const seconds = Number(process.argv[3] ?? 30);

function solve(ch: Challenge) {
  const t0 = Date.now();
  const sx = ch.station.x;
  const sy = ch.station.y;
  const ex = sx - 1; // the train must arrive from the west neighbour
  const ey = sy;
  let best = -1;
  let bestRoute: Route = [];
  let found = 0;
  const hist = new Map<number, number>();
  const used: Record<string, number> = {};
  const route: Route = [];
  const visited = new Set<string>([`${sx},${sy}`]);
  let timedOut = false;
  let nodes = 0;

  const dfs = (x: number, y: number, dir: Dir, h: number, speed: number, cost: number) => {
    if (timedOut) return;
    if ((++nodes & 4095) === 0 && Date.now() - t0 > seconds * 1000) {
      timedOut = true;
      return;
    }
    const nx = x + DX[dir]!;
    const ny = y + DY[dir]!;
    if (nx === sx && ny === sy) {
      if (dir !== 1 || h !== 0) return;
      const ev = evaluate(ch, route);
      if (!ev.valid) return;
      found++;
      hist.set(ev.score, (hist.get(ev.score) ?? 0) + 1);
      if (ev.score > best || (ev.score === best && ev.stats.cost < bestRoute.reduce((a, p) => a + PIECES[p.type].cost, 0))) {
        best = ev.score;
        bestRoute = route.map((p) => ({ ...p }));
      }
      return;
    }
    const k = cellKind(ch, nx, ny);
    if (k === null || isBlocked(k) || visited.has(`${nx},${ny}`)) return;
    const dist = Math.abs(nx - ex) + Math.abs(ny - ey);
    if (cost + 8 * (dist + 1) > ch.budget) return;
    visited.add(`${nx},${ny}`);
    for (const type of BUILD_ORDER as BuildPiece[]) {
      const lim = ch.inventory[type];
      if (lim !== undefined && (used[type] ?? 0) >= lim) continue;
      const c = cost + PIECES[type].cost;
      if (c > ch.budget) continue;
      for (const rot of rotationsForEntry(type, dir)) {
        const out = exitDir(type, rot, dir);
        if (out === null) continue;
        let hOut = h;
        let sOut = speed;
        if (type === 'lift') { hOut = h + 1; sOut = 2; }
        if (type === 'drop') { hOut = h - 1; sOut = Math.min(speed + 2, 5); }
        if (hOut < 0 || hOut > ch.limits.maxHeight) continue;
        if (k === 'hill' && Math.min(h, hOut) < 1) continue;
        if (type === 'turn' && speed > 4) continue;
        if (type === 'loop') { if (speed < 3) continue; sOut = speed - 1; }
        if (type === 'brake') sOut = Math.min(speed, 2);
        if (ch.limits.maxSpeed !== undefined && sOut > ch.limits.maxSpeed) continue;
        // Returning to ground needs drops; prune if impossible.
        const dropsLeft = (ch.inventory.drop ?? 99) - (used.drop ?? 0) - (type === 'drop' ? 1 : 0);
        if (hOut > dropsLeft) continue;
        used[type] = (used[type] ?? 0) + 1;
        route.push({ x: nx, y: ny, type, rot });
        dfs(nx, ny, out, hOut, sOut, c);
        route.pop();
        used[type]!--;
      }
    }
    visited.delete(`${nx},${ny}`);
  };
  dfs(sx, sy, 1, 0, 2, 0);
  return { best, bestRoute, found, hist, timedOut, ms: Date.now() - t0 };
}

for (const ch of CHALLENGES) {
  if (only && ch.id !== only) continue;
  const w = evaluate(ch, ch.witness);
  console.log(`\n== ${ch.number} ${ch.name}  budget ${ch.budget}`);
  console.log(`witness: ${w.valid ? `score ${w.score} [${w.riders.map((r) => r.score).join(',')}] cost ${w.stats.cost}` : `INVALID ${w.error?.message}`}`);
  const r = solve(ch);
  const top = [...r.hist.entries()].sort((a, b) => b[0] - a[0]).slice(0, 8);
  const ev = evaluate(ch, r.bestRoute);
  console.log(`routes ${r.found}${r.timedOut ? ' (timeout)' : ''} in ${r.ms}ms; best ${r.best} [${ev.riders.map((x) => x.score).join(',')}] cost ${ev.stats.cost} len ${ev.stats.length}`);
  console.log(`top scores: ${top.map(([s, n]) => `${s}×${n}`).join('  ')}`);
  console.log(`best route: ${encodeRoute(r.bestRoute)}`);
}

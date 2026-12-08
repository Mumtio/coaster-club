// Calibration: every witness must ride clean; physical rule errors must fail.
import { CHALLENGES, challengeForDay } from '../src/shared/core/challenges';
import { evaluate } from '../src/shared/core/engine';
import { TrainPath, TILE } from '../src/client/game/track';
import { RideSim, crashPlan } from '../src/shared/core/physics';
import type { Challenge, Route, TileTrace } from '../src/shared/core/types';

export function ride(ch: Challenge, tiles: TileTrace[], closed: boolean) {
  const path = new TrainPath(ch, tiles);
  const sim = new RideSim(path, tiles.map((t) => t.type), { closed, start: TILE * 0.78 });
  let n = 0;
  while (!sim.done && n++ < 120 * 120) sim.step();
  return sim;
}
const fmt = (s: RideSim) => `home=${(s.stationEntryV ** 2).toFixed(0)} fail=${s.failure?.kind ?? '-'} t=${s.t.toFixed(1)} top=${s.topSpeed.toFixed(1)} up=[${s.minUp.toFixed(2)},${s.peakUp.toFixed(2)}] side=${s.peakSide.toFixed(2)} air=${s.airtime.map((a) => a.toFixed(2)).join('/')}`;

const days = [...CHALLENGES, ...Array.from({ length: 14 }, (_, i) => challengeForDay(i + 8))];
for (const ch of days) {
  const ev = evaluate(ch, ch.witness);
  const s = ride(ch, ev.trace.tiles, true);
  console.log(ch.id.padEnd(16), fmt(s));
}
// Synthetic failures on River Run's witness.
const river = CHALLENGES[0]!;
const cases: [string, Route][] = [];
// loop-slow: put the loop right after the station
const w = river.witness;
console.log('witness', JSON.stringify(w.map((p) => [p.x, p.y, p.type, p.rot])));
const bridge = CHALLENGES[3]!;
const swap = (ch: Challenge, x: number, y: number, type: string): Route => ch.witness.map((p) => (p.x === x && p.y === y ? { ...p, type: type as Route[number]['type'] } : p));
const findT = (ch: Challenge, t: string) => ch.witness.find((p) => p.type === t)!;
const failCases: [string, Challenge, Route][] = [
  ['turn-fast (bridge, brake->straight)', bridge, swap(bridge, findT(bridge, 'brake').x, findT(bridge, 'brake').y, 'straight')],
  ['approach (river, brake->straight)', river, swap(river, findT(river, 'brake').x, findT(river, 'brake').y, 'straight')],
  ['loop-slow (river, lift->loop)', river, swap(river, findT(river, 'lift').x, findT(river, 'lift').y, 'loop')],
];
for (const ch of CHALLENGES) {
  for (const b of ch.witness.filter((p) => p.type === 'brake')) failCases.push([`${ch.id} no brake @${b.x},${b.y}`, ch, swap(ch, b.x, b.y, 'straight')]);
}
for (const [name, ch, r] of failCases) {
  const ev = evaluate(ch, r);
  const plan = crashPlan(ch, r, ev);
  console.log(name.padEnd(40), (ev.error?.code ?? 'valid').padEnd(10), plan ? fmt(ride(ch, plan.tiles, plan.closed)) : ev.valid ? fmt(ride(ch, ev.trace.tiles, true)) : 'no plan');
}
const arg = process.argv[2];
if (arg) {
  const route = JSON.parse(arg) as [number, number, string, number][];
  cases.push(['custom', route.map(([x, y, type, rot]) => ({ x, y, type, rot }) as Route[number])]);
}
for (const [name, r] of cases) {
  const ev = evaluate(river, r);
  const plan = crashPlan(river, r, ev);
  console.log(name, ev.error?.code, plan ? fmt(ride(river, plan.tiles, plan.closed)) : 'no plan');
}

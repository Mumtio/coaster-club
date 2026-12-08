# Coaster Club: Draw

**A daily coaster puzzle. Draw the track. Hit every orb. Let real physics decide.**

Every day the park gets new land, glowing checkpoint orbs on the ground and in the sky, and three riders with opinions. Draw a coaster freehand from the station, raise its dots into hills, pass through every orb and bring it back into the station. Then press Run. Real physics decides whether the train makes it: it can fly off a tight curve, roll back on a hill that is too tall, or crash into rocks and trees.

Coaster Club is an original game. It was released first as a standalone web game (a tile-building puzzle), then **ported to Reddit** with Devvit Web. This build turns the same characters, parks, train, physics engine and rules core into a drawing game. Both builds share one codebase.

- **Play the original web release:** https://mumtio.github.io/coaster-club/
- **Play on Reddit:** r/Coasterclubdraw

---

## How to play

1. **Draw.** Drag from the glowing dot at the station's front. The track follows your finger, a control point every 0.8 cells.
2. **Raise.** Tap a dot, then drag up or down to set its height (0 to 4 levels). On a keyboard, use ↑ and ↓.
3. **Pass every orb.** Orbs light up green when your track goes through them.
4. **Close the circuit.** Draw back into the station's rear. The track snaps shut.
5. **Run.** Ride in the front car or watch from the park. If the ride fails, the crash card names the one rule you broke, and you can replay it in slow motion.
6. **Submit once.** Your first clean ride is your official score.

### Ranking

Rider happiness first, then the cheapest track.

```
score = floor(0.6 × average rider + 0.4 × lowest rider)
```

Ties break by lowest rider, then cheapest track, then earliest submission. Each rider's wishes are measured on the real ride: top speed, airtime, peak G, sideways G, height, drops, views and track length.

### Physics rules

| What you draw | What happens |
| --- | --- |
| A tight curve taken fast | Side or vertical load exceeds the wheel rating. The train derails and flies off. |
| A hill taller than the lift | The train runs out of energy and rolls back. |
| Track low over rocks, trees or a hill | The train crashes into them. |
| Falling rocks | Pass at 47 km/h or more. |
| Wind gust | Keep the track on the ground. |
| Worn rail | Pass under 38 km/h. |
| Gorge | Raise the track over it. |

The first climb is a chain lift. Curves bank by themselves for the speed the train should have there. The last stretch before the station is a brake run.

### Controls

| | Desktop | Touch |
| --- | --- | --- |
| Draw | Drag from the end of the track | Drag from the end of the track |
| Height | Click a dot, drag up or down; ↑ ↓ | Tap a dot, drag up or down |
| Camera | Drag empty ground to move, right-drag to turn, wheel to zoom | Drag to move, pinch to zoom and turn |
| Edit | `Ctrl+Z` / `Ctrl+Y`, `Del` erases the selected dot (or the whole track) | Toolbar buttons |

---

## Ride physics

Rides run on a fixed-timestep simulation (1/120 s), so a ride is identical on every device:

- **Train dynamics.** Three coupled cars, gravity along the track, rolling resistance and air drag.
- **Ride hardware.** Station launch, chain lift with anti-rollback, brake run, station brakes.
- **Rider G and wheel loads.** Vertical, sideways and forward G for every rider, live in the HUD, plus airtime. A wheel load over its rating derails the train.
- **Ballistic crashes.** Derailed cars fly with the momentum they had and land on the terrain.

**The server re-runs every submitted ride.** The client sends only the drawn points (3 characters each). The server decodes them, rebuilds the track, runs the same simulation and rejects anything that crashes or misses an orb.

---

## The port: standalone web game → Reddit

| | Standalone web (original release) | Reddit (Devvit Web port) |
| --- | --- | --- |
| Entry | `web/index.html` | `src/client/splash.html` (inline feed card) → `game.html` (expanded) |
| Identity | Anonymous, this browser | Reddit user |
| Saving | `localStorage` | Redis on the Devvit server |
| Official score | Saved locally | Re-simulated on the server; first submission wins |
| Leaderboard | Your own results | Per-post sorted set with replays of other players' rides |
| Sharing | Copy result text | Post your result as a comment |
| New puzzle | Rolls over at 00:00 UTC | Scheduler creates the daily post at 00:00 UTC |

The game code (`src/client/game`) and the rules core (`src/shared/core`) are the same in both builds. Only a small **platform adapter** differs (`src/client/platform/local.ts` vs `reddit.ts`).

What the Reddit version adds: a light feed card, server-checked scores, one post per day with its own leaderboard, streaks and flair, replays of anyone's ride, a pinned hub post, and a **park maker**. Players paint terrain and hazards, place up to six orbs at any height, and publish a park only after they have ridden it cleanly themselves.

---

## Daily content

Eleven hand-built parks across two map types (green parks and red-rock canyons), each with its own mood, terrain, hazards and rider trio. After the eleventh day the parks return as **remixes** with a new trio of riders.

Every park ships with a hidden **witness**: a drawn ride that passes every orb cleanly. `scripts/drawwit.ts` searches for one per park and places the orbs on its path, so every daily park is solvable by construction. The tests re-run every witness.

---

## Assets and IP

Everything in Coaster Club is original and made in code:

- **3D** – all models are built from three.js primitives at runtime: track, train, riders, trees, rides, water.
- **Textures** – generated procedurally on canvas.
- **Sound** – synthesized live with the Web Audio API.
- **Faces and icons** – hand-written SVG.

No third-party art, audio, fonts or models are used. The design, rules, characters and physics handbook are the author's own.

---

## Project layout

```
src/shared/core/      rules core: drawn tracks (draw.ts), ride simulation (physics.ts, drawSim.ts), parks, riders
src/shared/api.ts     client ↔ server types
src/server/           Hono server on Devvit: /api (init, submit, draft, leaderboard, share), menu, scheduler, triggers
src/client/game/      the game: app/UI, three.js scene, track geometry, train, physics, audio
src/client/platform/  platform adapters (local web, Reddit)
src/client/splash.*   inline Reddit feed card
web/                  standalone web entry
tests/                rules and physics tests
scripts/solve.ts      puzzle solver; scripts/physcal.ts physics calibration report
```

## Development

Requires Node 24+.

```bash
npm install
npm test                 # rules, physics and builder tests (26)
npm run test:types       # TypeScript project build
npm run lint

npm run web              # standalone game on a local dev server
npm run build:web        # standalone build → dist/web

npm run login            # Devvit
npm run dev              # devvit playtest on your test subreddit
npm run build            # Devvit client + server → dist/client, dist/server
npm run deploy           # type-check, lint, devvit upload
```

Puzzle tools:

```bash
npx tsx scripts/solve.ts river-run 20   # best score search for a day
npx tsx scripts/physcal.ts              # physics calibration across all days
```

## License

BSD-3-Clause.

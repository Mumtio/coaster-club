# Coaster Club

**A daily roller-coaster puzzle. Build one ride. Make every passenger happy.**

Every day the park gets a new plot of land, a budget, a box of track pieces and three passengers with opinions. Build a closed circuit from the station and back, test-ride it as often as you like, then lock in one official ride for the daily leaderboard.

Coaster Club is an original game. It was released first as a standalone web game, then **ported to Reddit** with Devvit Web. This repository holds both builds, which share the same rules engine.

- **Play the original web release:** https://mumtio.github.io/coaster-club/

---

## How to play

1. **Read the riders.** Each passenger has three wishes worth points. Maya wants a loop and speed, Noah wants a gentle ride, Iris wants a view. Wishes often conflict, and that is the puzzle.
2. **Build.** Pick a piece and tap a cell. Pieces snap to the track and rotate themselves to connect where they can. Tap a placed piece to rotate it.
3. **Close the circuit.** Leave from the front of the station and come back into its rear, at ground level, slowly enough to stop.
4. **Test ride.** Ride in the front car or watch from the park. Riders react to each piece as they hit it.
5. **Submit once.** Your first submission is your official score. After that, practice freely and compare your ride with the leaderboard.

### Score

Each rider scores 0–100 from the wishes you meet:

```
score = floor(0.6 × average rider + 0.4 × lowest rider)
```

Pleasing two riders and ignoring the third costs you. Ties on the leaderboard break by lowest rider, then cheapest build, then fastest submission.

### Pieces and rules

| Piece | Cost | Effect |
| --- | --- | --- |
| Station | – | Start and finish. The train leaves at speed 2. |
| Straight | 8 | Keeps speed. |
| Turn | 8 | 90° turn. Entry speed must be 4 or less. |
| Climb | 22 | Raises the track one level and sets speed to 2. |
| Drop | 18 | Lowers the track one level, +2 speed (max 5). |
| Loop | 35 | Needs entry speed 3 or more. Costs 1 speed. |
| Scenic | 10 | Counts as a vista beside a viewpoint (eye marker). |
| Brake | 12 | Caps speed at 2. |

The ride needs at least 8 tiles. It must stay within the day's height limit, avoid trees, rocks and open water (bridges are fine), and reach the station at speed 2 or less.

### Controls

| | Desktop | Touch |
| --- | --- | --- |
| Place / rotate | Click a cell / click a piece | Tap |
| Camera | Drag to orbit, right-drag to pan, wheel to zoom | Drag to pan, pinch to zoom and rotate |
| Shortcuts | `1–7` pieces, `R` rotate, `Del` remove, `Ctrl+Z` / `Ctrl+Y` undo / redo | Toolbar buttons |

---

## Ride physics and crash tests

Test rides run on a real (if friendly) physics simulation, built from the *Coaster Club Physics Handbook*:

- **One-dimensional train dynamics.** Arc length `s` and shared speed `v`. Gravity is resolved along the track for each of the three coupled cars, plus rolling resistance `C_rr·|N|` and air drag `½ρC_dA·v²`.
- **Ride hardware.** Launch tyres in the station, a speed-regulated climb with anti-rollback dogs, magnetic brakes that never reverse the train, trims on every loop, and station brakes with a rated capacity.
- **Rider G and wheel loads.** From `a = a_t·T + v²·κ` the game derives vertical, sideways and forward G for every rider, live in the HUD, plus airtime.
- **Fixed timestep.** Semi-implicit Euler at 1/120 s with an accumulator, so a ride is identical at 30, 60 or 144 FPS.

**When a route breaks a physical rule, the test ride shows you what happens instead of only naming the rule:**

| Rule broken | What you see |
| --- | --- |
| Turn entered too fast | Side loads exceed the guide-wheel rating. The train derails and flies off with the momentum it had, never with added upward velocity. |
| Loop entered too slowly | The train runs out of energy, rolls back and settles. Rollback is not a crash. |
| Arriving too fast | The station brakes can't absorb the energy and the train hits the end buffer. |

A **"what went wrong"** card follows. It names the part that failed, its load against its rating in kN, the speed, the piece, and the rule behind it. You can replay the failure in slow motion.

**Physics never touches the score.** Ranking uses the integer puzzle rules above, which the server re-checks on every submission. Every player on every device gets the same result for the same route. The simulation is calibrated so that every legal route rides clean and every physically illegal one fails. Automated tests check this for all hand-built daily solutions and 14 remix days.

---

## The port: standalone web game → Reddit

| | Standalone web (original release) | Reddit (Devvit Web port) |
| --- | --- | --- |
| Entry | `web/index.html` | `src/client/splash.html` (inline feed card) → `game.html` (expanded) |
| Identity | Anonymous, this browser | Reddit user |
| Saving | `localStorage` | Redis on the Devvit server |
| Official score | Saved locally | Validated on the server; first submission wins |
| Leaderboard | Your own results | Per-post sorted set with replays of other players' rides |
| Sharing | Copy result text | Post your result as a comment (as you, with permission) |
| New puzzle | Rolls over at 00:00 UTC | Scheduler creates the daily post at 00:00 UTC |
| Old days | `?day=N` in the URL | Each day is its own post |

The game code (`src/client/game`) and rules engine (`src/shared/core`) are identical in both builds. Only a small **platform adapter** differs (`src/client/platform/local.ts` vs `reddit.ts`). What the Reddit port adds:

- **A feed-friendly first screen.** A light inline splash shows today's park, riders and your status without loading 3D. The full game opens in expanded mode.
- **Server-authoritative scoring.** The client sends only the encoded route. The server decodes it strictly, re-runs the rules engine, rejects stale rule versions, and claims the first result atomically (`SET NX`).
- **A community loop.** One post per day, a leaderboard per post, streaks and user flair, comments with your score, and replays of anyone's winning design on your own board.
- **Moderator tools.** Menu actions to post today's puzzle or force a fresh post. An install trigger creates the first one.

---

## Daily content

Seven hand-built parks, each with a distinct mood (sunny day, golden hour, sunset, festival, night). Each has its own terrain, inventory, budget and rider trio. Day 1 is 2026-12-08 UTC. After day 7 the parks repeat as **remixes**: same land, a new seeded trio of riders from a pool of 10.

Every park ships with a hidden **witness** route that proves it can be solved. No witness reaches 100: each day forces a trade-off. A depth-first solver (`scripts/solve.ts`) was used to check the best possible score for each day.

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
src/shared/core/      rules engine: pieces, tracing, scoring, route codec, challenges, riders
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

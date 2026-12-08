# Draw-a-coaster Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a separate Devvit app (`coasterclubdraw`, r/Coasterclubdraw) where you draw a closed coaster circuit freehand, raise parts of it, pass every checkpoint orb, and real physics decides the ride.

**Architecture:** drawn control points become a Catmull-Rom path in the same `PathLike` shape the existing `RideSim` consumes. The simulation moves to `src/shared/core` so the server re-runs submitted tracks and owns the score. The client keeps the 3D park, train, riders, posts and leaderboard. Only building, track rendering and scoring change.

**Tech Stack:** TypeScript, three.js, Devvit Web (Hono server, Redis), node:test via tsx.

**Spec:** `docs/superpowers/specs/2026-12-08-draw-coaster-design.md`

## Global Constraints

- Work in the worktree `C:\CoasterClubDraw` on branch `draw`. Coaster Club on `main` and in r/CoasterClubFun stays untouched.
- App name `coasterclubdraw`. Upload from u/Lower_Key6717. Never `devvit publish`.
- No mass posting: install makes the daily post and the pinned hub only. The upgrade trigger makes no posts.
- The track must close back into the station. Run is disabled until it does.
- Score: 60% average plus 40% least happy rider. Ties go to the lower cost. Crashed or incomplete rides cannot be submitted.
- The server's simulation is the official result.
- Keep Coaster Club's own art, parks and riders. Copy nothing from the reference game.
- Everything from Coaster Club stays (user, 2026-12-08): leaderboard, replays, sharing a ride as a comment, posts for parks and challenges, the pinned hub, the custom level maker, and both map types (park and canyon).

## Review Focus

1. **Drawing back over the station or off the park edge:** points outside the park are clamped to it, and points inside the station cell are ignored. Test: `clamps points outside the park`.
2. **A tiny track (2–3 points) or a self-crossing at the same height:** the simulation still returns a result. A crossing is allowed, not a crash. Test: `short closed track simulates`.
3. **A malformed route string from a client:** `decodeDraw` returns null and the server answers 400. Test: `decodeDraw rejects junk`.
4. **The same track on client and server:** same orbs passed and same score. Test: `simulateDraw is deterministic`.
5. **Touch:** drawing with one finger never pans the camera, and two fingers pan or zoom. Manual check in a mobile-sized browser.

---

### Task 1: Worktree, app identity, shared physics

**Files:** worktree setup; `devvit.json`, `package.json` (name `coasterclubdraw`); `git mv src/client/game/physics.ts src/shared/core/physics.ts` and fix imports; `src/server/routes/triggers.ts` (no park posts on upgrade, `TEST_SUBREDDIT = 'coasterclubdraw'`).

- [ ] Commit today's work on `main`, then `git worktree add ../CoasterClubDraw -b draw` and run `npm install` there.
- [ ] Move the physics file and update imports. `npx tsc --build` and `npm test` pass, 30/30.
- [ ] Commit.

### Task 2: Drawn track model (`src/shared/core/draw.ts`)

**Interfaces (produces):**
- `type DrawPoint = { x: number; z: number; h: number }`: tile units on a 0.25 grid, cell centres on integers; `h` in levels on a 0.25 grid, from 0 to 4.
- `encodeDraw(pts: DrawPoint[]): string` and `decodeDraw(s: string): DrawPoint[] | null`. At most 80 points.
- `stationExit(ch)` and `stationEntry(ch)`: the east and west edges of the station cell at h 0.
- `isClosed(ch, pts): boolean`: the last point is within 0.6 tiles of `stationEntry`.
- `buildDrawPath(ch, pts): DrawPath`, where `DrawPath = PathLike & { types: PieceType[]; samples: { x; z; h }[] }`.
  - The path runs: station (type `station`), the first climb up to its peak (`lift`), the rest (`straight`), and the last 1.5 tiles before the station (`brake`).
  - Samples are about 0.1 tile apart. Ups are banked by horizontal curvature, clamped to 50°.
- `parkCost(path): number`: track length × 2 plus total support height × 3, rounded.

**Tests (`tests/draw.test.ts`):** `encode/decode round-trips`, `decodeDraw rejects junk`, `clamps points outside the park`, `isClosed needs the end near the station entry`, `first climb is a lift`.

### Task 3: Ride simulation and scoring (`src/shared/core/drawSim.ts`)

**Interfaces:**
- Consumes `RideSim` and `PHYS` from shared physics, and `buildDrawPath` from Task 2.
- Produces `simulateDraw(ch, pts): DrawResult`, where `DrawResult` is:
  - `ok: boolean`: closed, no crash, every orb passed;
  - `failure`: a `Failure`, or `{ kind: 'crash', … }` for an obstacle, or `null`;
  - `orbs: boolean[]`;
  - `stats: { topKmh; airtime; peakG; sideG; height; trackLen; drops; views; cost }`;
  - `riders: RiderResult[]`, `score`, `minRider`.
- `drawWish(w: Wish): Wish` maps the rider pool's tile wishes onto these physics measures.

The simulation runs to `done`, at most 120 simulated seconds. An orb is passed when the lead car comes within 0.45 tiles of it. An obstacle crash happens when the lead car is in a rock, old tree or hill cell below 1 level.

**Tests:** `simulateDraw is deterministic`, `every park witness passes all orbs cleanly`, `a tight fast curve derails`, `a climb above the lift peak rolls back`, `track through a rock crashes`, `short closed track simulates`.

### Task 4: Park data (`src/shared/core/challenges.ts`, `types.ts`)

- [ ] Add `orbs: { x; z; h }[]` and `drawWitness: string` to `Challenge`.
- [ ] Author 2–5 orbs and a witness for each park. A helper script, `scripts/drawwit.ts`, proposes a witness through the orbs and checks it with `simulateDraw`.
- [ ] Ship only parks whose witness passes. The rest are left out of the rotation.

### Task 5: Server (`src/server/routes/api.ts`)

- [ ] `/api/submit` decodes with `decodeDraw` and scores with `simulateDraw`. Submissions where `!ok` are rejected with the failure's text.
- [ ] Ranking uses `rankValue(score, minRider, cost, elapsed)`.
- [ ] Drafts and replays carry the encoded draw string.

### Task 6: Client drawing and rendering

**Files:** `src/client/game/drawer.ts` (input), `src/client/game/drawMesh.ts` (rails, ties and supports from the samples, reusing the `track.ts` materials), `scene.ts` (`setDrawTrack`, orbs, handles, `startDrawRide`), `app.ts` (draw toolbar: Undo, Clear, Run; HUD orbs `n/m`; results; crash card with the broken rule).

- **Drawing:** pointer down near the station exit or the current end starts drawing. Each 0.8 tile of drag adds a point, and points snap closed near the station entry.
- **Raising:** tap a handle to select it, then vertical drag changes `h` by one level per 40 px.
- **Camera:** dragging empty ground pans, and pinch or two fingers zoom or rotate.
- **Orbs:** glowing spheres with a ground stalk. They light up when passed during the ride.
- [ ] Manual check in the web build at 400×720 and 900×640.

### Task 6b: Level maker and player parks for drawing

**Files:** `src/client/game/editor.ts`, `src/shared/core/custom.ts`, and the `/api/park` route in `src/server/routes/api.ts`.

- [ ] The editor gains an **Orb** brush. Tap a spot to place or remove an orb, and drag up to set its height (0 to 4 levels). It allows 1 to 6 orbs. The terrain brushes and the biome and mood settings stay.
- [ ] Publishing works as before: you must draw a track and finish a clean ride first. That track is the park's witness.
- [ ] `encodePark` and `decodePark` carry `orbs` and `drawWitness`. The server accepts a park only when `simulateDraw(park, witness).ok`.
- [ ] Test: `custom park round-trips with orbs and witness`, and `custom park without a passing witness is rejected`.

### Task 7: Ship

- [ ] Typecheck, lint, test and build all pass.
- [ ] Upload, then install on r/Coasterclubdraw (the trigger makes the daily post and the pinned hub).
- [ ] Update the README's game description and How to play for drawing.

# Draw-a-coaster mode: design

Date: 2026-12-08. Deadline: 2026-12-09 08:00 GMT+6 (02:00 UTC), about 8 hours from writing.

## Intent

This is the player's original vision for Coaster Club. You draw a coaster freehand, then shape it: bend a stretch, or raise part of it high. Each park has checkpoints, some on the ground and some floating in the sky. The track must pass through every checkpoint. Rider happiness is the score on top of that.

When you press Run, real physics decides what happens. The train can fly off a curve high in the air, crash into something, or fail to make a climb. The tile puzzle built so far was a misreading of this idea.

Reference for the mechanics only: the "Coaster Crash Course" launch trailer (watched frame by frame). It shows a smooth track drawn from a station by dragging across the ground. Dots along the track can be dragged up to make hills, and a shadow line on the ground shows the height. Glowing orbs mark the checkpoints. During the ride the HUD shows speed, G-force, a timer and checkpoints passed. Crashes end in a cartoon puff of smoke.

## Goals

- **Drawing:** draw a smooth track from the station by dragging across the ground. It must connect: the circuit leaves the station's exit and comes back into its entry.
- **Shaping:** raise or lower any part of the track by dragging handle dots up or down. Supports and a ground shadow make the height readable.
- **Checkpoints:** each park has glowing orbs at fixed positions and heights. A ride counts only if the train passes through every orb without crashing.
- **Run:** the existing ride physics runs the train on the drawn curve. Possible outcomes:
  - **Fly off:** a curve is too tight for the speed, so the side or up load exceeds the wheel rating.
  - **Roll back:** the train runs out of energy on a climb.
  - **Crash:** the track runs through an obstacle cell (rock, old tree, hill) at ground height, or the train lands after flying off.
  - **Finish:** the train comes back into the station and stops.
- **Score:** rider happiness from the actual ride: 60% average plus 40% least happy rider, the formula the game already uses.
  - Ties go to the cheapest track. Cost comes from track length plus support height and is shown as coins.
  - A crashed or incomplete ride cannot be submitted.
- **Fair rankings:** the server re-runs the submitted track with the same physics code, and its result is the official score.
- **Daily game:** daily posts, one post per park, the pinned hub, streaks, leaderboards and replays keep working.

## Non-goals (this deadline)

- Hazard rules (rockfall, gusts and so on): not used in this mode.
- Loops and inversions: a drawn track cannot loop.
- Manual banking: banking follows the curve automatically.

## Anti-goals

- Copying the reference game's look, names, levels or art. The parks, riders and art stay Coaster Club's own.
- A ranking that differs between devices. The server's simulation is the truth.
- Drawing that only works with a mouse. It must be comfortable with a finger in a Reddit post.

## Constraints

- **Platform:** Devvit Web plus three.js, shown inside a Reddit post on mobile and desktop.
- **Determinism:** the physics already uses a fixed 1/120 s step and gives the same ride at 30, 60 and 144 FPS. It imports only shared types and `exitDir`, so it can move to `src/shared/core` and run on the server.
- **Award category (Best Ported Daily Game):** the standalone web build (`dist/web`, GitHub Pages) shares the engine and should get the same mode, so the two stay one game.

## Approaches

- **A. Smooth freehand track, physics decides (picked by the user).** The drawn curve becomes a sampled path for the existing ride simulation. Orbs and scoring come from the simulation, and the server re-runs it.
- **B. Draw across the grid; the existing tile rules decide.** Tiles lay themselves along the drag. It's safe and quick (about 3 hours, every test carries over), but it looks blocky and physics stays decoration. Rejected: physics deciding the outcome is the heart of the idea.
- **C. Rewrite as a new, simpler game.** Rejected: it throws away the 3D parks, riders, train, posts and leaderboards with 8 hours to go.

## Decided

| Decision | Choice | By |
|---|---|---|
| Approach | A | user |
| Drawing | draw on the ground, then drag handles to raise | user |
| Ranking | rider happiness first, cheapest track second | user |
| Circuit | the track must connect back into the station | user |
| Kept features | leaderboard, replays, sharing a ride as a comment, posts for parks and challenges, the pinned hub, the custom level maker (now with orbs), and both map types | user |
| App | a separate new Devvit app; Coaster Club stays as it is in r/CoasterClubFun | user |
| Community | r/Coasterclubdraw | user |
| Posting | no mass posting: the previous community may be banned for spam. Only the daily post, the pinned hub, and park posts made one at a time when a player first opens that park | user (reason), builder (rule) |

## Builder's calls (marked so the user can check them)

- **Curve:** a centripetal Catmull-Rom spline through the control points, sampled about every 0.1 tile.
  - Each control point is (x, z) on a quarter-tile grid plus a height in steps of 0.25 levels, kept between 0 and 4.
  - The control points are the route that gets saved and sent to the server, about 6 bytes per point.
- **Drawing input:** dragging from the station's exit drops a control point at roughly every 0.8 tile of drag distance. Undo removes the last stretch, and redrawing from any handle replaces the track after it.
- **Raising:** dragging a handle vertically changes its height.
  - On touch, tap a handle to select it, then drag up or down.
  - With a mouse, drag the handle itself.
  - Dragging the empty map still pans the camera.
- **Start and end:** the station sends the train out at chain speed, and the first climb after the station is chain-lifted up to its peak, like a real lift hill. Everything after that peak is gravity only, so a later climb taller than the energy left becomes a rollback.
  - When the drawing comes within about 0.6 tiles of the station's entry, the track snaps closed.
  - The last 1.5 tiles before the station are an automatic brake run, so a connected track always arrives safely. The circuit's height must come back down to station level.
  - **Run** stays disabled until the circuit is closed.
- **Obstacles:** a track sample inside a rock, old tree or hill cell below 1 level of height is a crash. Water needs no clearance. Track below ground is clamped to the ground.
- **Orbs:** an orb is passed when the lead car's path comes within 0.45 tiles of its centre. Parks get 2 to 5 orbs, placed by hand to use the terrain.
- **Rider wishes:** rewritten as physics measures: top speed (km/h), airtime seconds, peak G, gentlest side G, highest point, track length, and passing near a view marker. Loop and inversion wishes are dropped from the rider pool for this mode.
- **Solvable parks:** every shipped park carries a witness track that a test proves passes all its orbs cleanly. If time runs short, ship fewer parks rather than unproven ones.
- **Not used in this mode:** the tile engine (`engine.ts` `evaluate`) and its tests. They stay in the repo so the current game keeps working.

- **Separate app setup:** a git worktree on a new `draw` branch at `C:\CoasterClubDraw`, with its own Devvit app name (`coasterclubdraw`), uploaded from u/Lower_Key6717.
  - The current Coaster Club work is committed on `main` first, so the branch starts from it.
  - The install trigger makes only the daily post and the pinned hub. The upgrade trigger makes no posts.

## Open

None.

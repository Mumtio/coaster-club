// Tap-to-build: the turn at the end of the track bends toward the next cell you tap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGES } from '../src/shared/core/challenges';
import { publicChallenge } from '../src/shared/core/challenges';
import { Builder } from '../src/client/game/builder';

const river = publicChallenge(CHALLENGES[0]!); // station (2,1), exits east

test('end turn bends toward the next tapped cell', () => {
  const b = new Builder(river);
  b.placeAuto(3, 1, 'turn', 1);
  b.placeAuto(3, 2, 'turn', 1);
  // Player wants to head east from (3,2), not back west under the station.
  b.placeAuto(4, 2, 'straight', 1);
  const tiles = b.ev.trace.tiles.map((t) => `${t.x},${t.y}`);
  assert.deepEqual(tiles, ['2,1', '3,1', '3,2', '4,2']);
  assert.equal(b.ev.trace.openEnd?.x, 5);
});

test('first turn flips north when the player taps above it', () => {
  const b = new Builder(river);
  b.placeAuto(3, 1, 'turn', 1);
  b.placeAuto(3, 0, 'straight', 1);
  assert.deepEqual(b.ev.trace.tiles.map((t) => `${t.x},${t.y}`), ['2,1', '3,1', '3,0']);
});

test('bend and placement undo as one step', () => {
  const b = new Builder(river);
  b.placeAuto(3, 1, 'turn', 1);
  b.placeAuto(3, 2, 'turn', 1);
  const before = JSON.stringify(b.route);
  b.placeAuto(4, 2, 'straight', 1);
  b.undo();
  assert.equal(JSON.stringify(b.route), before);
});

test('back chain turn bends to accept the tapped cell', () => {
  const b = new Builder(river);
  // Station rear is (1,1), entered heading east. A turn there feeding east.
  b.placeAuto(1, 1, 'turn', 1);
  const t = b.at(1, 1)!;
  // Tap below it: the turn should now take its entry from (1,2).
  b.placeAuto(1, 2, 'straight', 0);
  const be = b.backEnd();
  assert.deepEqual(be && { x: be.x, y: be.y }, { x: 1, y: 3 }, `turn rot was ${t.rot}`);
});

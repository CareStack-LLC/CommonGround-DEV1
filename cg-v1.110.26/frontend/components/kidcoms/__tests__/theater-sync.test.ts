import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  expectedPosition,
  shouldCorrectDrift,
  keepPresentingOnConflict,
  MIN_CORRECTION_GAP_MS,
} from '../theater-sync';
import { readTheaterMessage, theaterMessage } from '../theater-protocol';

test('clock advances while playing and holds while paused', () => {
  assert.equal(expectedPosition(10, true, 1_000, 3_500, 100), 12.5);
  assert.equal(expectedPosition(10, false, 1_000, 3_500, 100), 10);
});

test('clock never passes the end of the video', () => {
  assert.equal(expectedPosition(99, true, 0, 10_000, 100), 100);
});

test('the presenter is never corrected', () => {
  assert.equal(
    shouldCorrectDrift(0, 30, { following: false, buffering: false, sinceLastCorrectionMs: 99_999 }),
    false,
  );
});

test('a follower within a second is left alone', () => {
  assert.equal(
    shouldCorrectDrift(10.4, 11, { following: true, buffering: false, sinceLastCorrectionMs: 99_999 }),
    false,
  );
});

test('a follower far behind is corrected', () => {
  assert.equal(
    shouldCorrectDrift(5, 11, { following: true, buffering: false, sinceLastCorrectionMs: 99_999 }),
    true,
  );
});

test('a buffering follower is not forced to seek again', () => {
  assert.equal(
    shouldCorrectDrift(5, 11, { following: true, buffering: true, sinceLastCorrectionMs: 99_999 }),
    false,
  );
});

test('corrections are rate limited', () => {
  assert.equal(
    shouldCorrectDrift(5, 11, {
      following: true,
      buffering: false,
      sinceLastCorrectionMs: MIN_CORRECTION_GAP_MS - 1,
    }),
    false,
  );
});

test('simultaneous presenters: exactly one keeps presenting', () => {
  assert.equal(keepPresentingOnConflict('a', 'b'), true);
  assert.equal(keepPresentingOnConflict('b', 'a'), false);
});

test('messages round-trip and carry only a title id', () => {
  const msg = theaterMessage('start', 'parent-1', {
    contentKind: 'movie',
    contentId: 'movie-42',
    currentTime: 12.5,
    isPlaying: true,
  });
  const read = readTheaterMessage(msg);
  assert.ok(read);
  assert.equal(read.action, 'start');
  assert.equal(read.contentId, 'movie-42');
  assert.equal(read.currentTime, 12.5);
});

test('messages with a negative or non-finite time are dropped or cleaned', () => {
  const bad = readTheaterMessage({
    type: 'theater_control',
    data: { v: 2, action: 'seek', senderId: 'x', currentTime: -5 },
  });
  assert.ok(!bad || bad.currentTime === undefined);
});

test("a person's seek applies on the presenter too", () => {
  assert.equal(
    shouldCorrectDrift(40, 80, { following: false, buffering: false, sinceLastCorrectionMs: 0, command: true }),
    true,
  );
});

test('paused players line up within 0.3s', () => {
  assert.equal(
    shouldCorrectDrift(43.69, 43.49, { following: true, buffering: false, sinceLastCorrectionMs: 99_999, paused: true }),
    false,
  );
  assert.equal(
    shouldCorrectDrift(44, 43.49, { following: true, buffering: false, sinceLastCorrectionMs: 99_999, paused: true }),
    true,
  );
});

test('the clock tick flag survives the message reader', () => {
  const read = readTheaterMessage(theaterMessage('seek', 'p', { currentTime: 5, tick: true }));
  assert.equal(read?.tick, true);
  assert.equal(readTheaterMessage(theaterMessage('seek', 'p', { currentTime: 5 }))?.tick, undefined);
});

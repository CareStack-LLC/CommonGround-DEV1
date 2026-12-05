import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  expectedPosition,
  shouldCorrectDrift,
  keepPresentingOnConflict,
  MIN_CORRECTION_GAP_MS,
} from '../theater-sync';
import {
  clampPage,
  isPageNumber,
  pageForCurrentBook,
  readTheaterMessage,
  theaterMessage,
} from '../theater-protocol';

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

test('storybook pages are whole numbers from 1', () => {
  assert.equal(isPageNumber(1), true);
  assert.equal(isPageNumber(12), true);
  assert.equal(isPageNumber(0), false);
  assert.equal(isPageNumber(-1), false);
  assert.equal(isPageNumber(2.5), false);
  assert.equal(isPageNumber(Number.NaN), false);
  assert.equal(isPageNumber('3'), false);
  const page = (currentPage: unknown) =>
    readTheaterMessage({
      type: 'theater_control',
      data: { v: 2, action: 'seek', senderId: 'x', currentTime: 1, currentPage },
    })?.currentPage;
  assert.equal(page(0), undefined);
  assert.equal(page(1.5), undefined);
  assert.equal(page(1), 1);
  assert.equal(page(7), 7);
});

test('a page turn without a named book is dropped', () => {
  assert.equal(
    readTheaterMessage({ type: 'theater_control', data: { v: 2, action: 'page', senderId: 'x', currentPage: 2 } }),
    null,
  );
});

test('pages are clamped to the book', () => {
  assert.equal(clampPage(0, 10), 1);
  assert.equal(clampPage(11, 10), 10);
  assert.equal(clampPage(4, 10), 4);
  assert.equal(clampPage(3, 0), 3);
  assert.equal(clampPage(Number.NaN, 10), 1);
});

test('a page turn only applies to the book open here', () => {
  const open = { kind: 'book' as const, id: 'book-a' };
  const turn = (contentId: string, currentPage: number) =>
    readTheaterMessage(theaterMessage('page', 'p', { contentKind: 'book', contentId, currentPage }))!;
  assert.equal(pageForCurrentBook(turn('book-a', 3), open), 3);
  assert.equal(pageForCurrentBook(turn('book-b', 3), open), null, 'stale page for another book');
  assert.equal(pageForCurrentBook(turn('book-a', 3), null), null);
  assert.equal(pageForCurrentBook(turn('book-a', 3), { kind: 'movie', id: 'book-a' }), null);
  assert.equal(pageForCurrentBook({ contentKind: 'book', contentId: 'book-a', currentPage: 0 }, open), null);
});

test("the presenter's snapshot carries the page for late joiners", () => {
  const read = readTheaterMessage(
    theaterMessage('start', 'p', { contentKind: 'book', contentId: 'book-a', currentPage: 5, isPlaying: false }),
  );
  assert.equal(read?.currentPage, 5);
  assert.equal(read?.contentKind, 'book');
});

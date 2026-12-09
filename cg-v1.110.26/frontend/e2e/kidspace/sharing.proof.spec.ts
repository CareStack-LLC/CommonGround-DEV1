/**
 * CALL-03: a book and a movie can be shared during a call (docs/kidspace/PROOF.md).
 *
 * Two separate browsers (a parent and a child) run the real Watch Together
 * component (components/kidcoms/theater-mode.tsx) on the harness page
 * /dev/watch-together/peer. The harness stands in for the Daily call: the app
 * messages Theater sends with `sendAppMessage` are carried between the two
 * browsers by this test (a relay in place of Daily), with nothing else
 * changed. The harness mounts Theater before the call object exists, the way
 * the call pages do. It also skips the playback grant (each device's grant is
 * proved in KS-05, KS-09 and PAR-02), and plays two local test files.
 *
 * A production build serves the harness only with ENABLE_DEV_HARNESS=1 on
 * `next start` (CI sets it and fails without it); locally they are skipped
 * without it, never faked.
 * Games over a real Daily room: kidspace-calls/calls.spec.ts A and B.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

const FIXTURES = join(__dirname, 'fixtures');
const VIDEO = readFileSync(join(FIXTURES, 'watch-together-test.mp4'));
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true };

interface Peer { ctx: BrowserContext; page: Page }

/**
 * Opens one harness peer in its own browser context. The page's
 * BroadcastChannel (the harness's stand-in for Daily) is replaced by a relay
 * through this test process to the other context.
 */
async function openPeers(browser: Browser, activity: 'book' | 'movie'): Promise<[Peer, Peer]> {
  const peers: Peer[] = [];
  for (const role of ['presenter', 'follower'] as const) {
    const ctx = await browser.newContext({
      ...TABLET,
      recordVideo: { dir: test.info().outputPath(`video-${role}`), size: TABLET.viewport },
    });
    await ctx.route('**/dev/read-together-test.pdf', (r) =>
      r.fulfill({ path: join(FIXTURES, 'test-book.pdf'), contentType: 'application/pdf' }));
    // With byte ranges, as a real server sends them: without them the browser
    // treats the film as unseekable and every seek lands on 0.
    await ctx.route('**/dev/watch-together-test.mp4', (r) => {
      const range = /bytes=(\d*)-(\d*)/.exec(r.request().headers()['range'] || '');
      if (!range) {
        return r.fulfill({ body: VIDEO, contentType: 'video/mp4', headers: { 'Accept-Ranges': 'bytes' } });
      }
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), VIDEO.length - 1) : VIDEO.length - 1;
      return r.fulfill({
        status: 206,
        body: VIDEO.subarray(start, end + 1),
        contentType: 'video/mp4',
        headers: { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${VIDEO.length}` },
      });
    });
    await ctx.exposeBinding('__harnessRelay', async ({ page }, msg: string) => {
      for (const other of peers) {
        if (other.page === page) continue;
        await other.page.evaluate((m) => (window as unknown as { __harnessDeliver?: (m: string) => void }).__harnessDeliver?.(m), msg).catch(() => {});
      }
    });
    await ctx.addInitScript(() => {
      const Native = window.BroadcastChannel;
      const mine: { onmessage: ((e: { data: unknown }) => void) | null }[] = [];
      (window as unknown as { __harnessDeliver: (m: string) => void }).__harnessDeliver = (m: string) => {
        const data = JSON.parse(m);
        mine.forEach((c) => c.onmessage?.({ data }));
      };
      class Relayed {
        onmessage: ((e: { data: unknown }) => void) | null = null;
        constructor() { mine.push(this); }
        postMessage(data: unknown) {
          (window as unknown as { __harnessRelay: (m: string) => Promise<void> }).__harnessRelay(JSON.stringify(data));
        }
        close() {}
        addEventListener() {}
        removeEventListener() {}
      }
      window.BroadcastChannel = function (name: string) {
        return name === 'watch-together-harness' ? new Relayed() : new Native(name);
      } as unknown as typeof BroadcastChannel;
    });
    const page = await ctx.newPage();
    peers.push({ ctx, page });
  }
  const [a, b] = peers;
  const res = await b.page.goto(`/dev/watch-together/peer?id=child-b&activity=${activity}`);
  if (res?.status() === 404) {
    // CI must run it; locally, say why it didn't.
    expect(process.env.CI, 'CI starts the frontend with ENABLE_DEV_HARNESS=1').toBeFalsy();
    test.skip(true, 'harness not served (start the frontend with ENABLE_DEV_HARNESS=1)');
  }
  await a.page.goto(`/dev/watch-together/peer?id=parent-a&role=presenter&activity=${activity}`);
  return [a, b];
}

async function closePeers(peers: Peer[]) {
  for (const p of peers) await p.ctx.close();
}

const progress = (page: Page) => page.getByRole('button', { name: /^Story progress, page \d+ of \d+$/ });
const videoTime = (page: Page) => page.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime);
const videoPaused = (page: Page) => page.locator('video').evaluate((v: HTMLVideoElement) => v.paused);

test.describe('CALL-03 sharing during a call', () => {
  test('CALL-03a a book opens on both screens and the pages turn together', async ({ browser }) => {
    const [parent, child] = await openPeers(browser, 'book');
    try {
      // The parent picked the book: it opens on the child's screen too, on page 1.
      await expect(progress(parent.page)).toHaveAccessibleName('Story progress, page 1 of 6');
      await expect(progress(child.page)).toHaveAccessibleName('Story progress, page 1 of 6');

      await parent.page.getByRole('button', { name: 'Next page' }).click();
      await parent.page.getByRole('button', { name: 'Next page' }).click();
      await expect(progress(child.page)).toHaveAccessibleName('Story progress, page 3 of 6');

      // Either side can turn the page.
      await child.page.getByRole('button', { name: 'Previous page' }).click();
      await expect(progress(parent.page)).toHaveAccessibleName('Story progress, page 2 of 6');
      await expect(progress(child.page)).toHaveAccessibleName('Story progress, page 2 of 6');
      await parent.page.screenshot({ path: test.info().outputPath('call-03-book-parent.png') });
      await child.page.screenshot({ path: test.info().outputPath('call-03-book-child.png') });
    } finally {
      await closePeers([parent, child]);
    }
  });

  test('CALL-03b a movie opens on both screens and plays, pauses and skips together', async ({ browser }) => {
    const [parent, child] = await openPeers(browser, 'movie');
    try {
      await expect(parent.page.locator('video')).toHaveCount(1);
      await expect(child.page.locator('video')).toHaveCount(1);

      // A browser may hold sound until the device is tapped once (a real tap).
      const tap = child.page.getByRole('button', { name: /Tap to watch together/ });
      const play = parent.page.getByRole('button', { name: 'Play' }).first();
      await play.click();
      if (await tap.isVisible().catch(() => false)) await tap.click();
      await expect.poll(() => videoPaused(child.page), { timeout: 15_000 }).toBe(false);
      await expect.poll(() => videoTime(child.page), { timeout: 15_000 }).toBeGreaterThan(2);
      // Playing together: the two clocks stay within a second and a half.
      const [ta, tb] = await Promise.all([videoTime(parent.page), videoTime(child.page)]);
      expect(Math.abs(ta - tb)).toBeLessThan(1.5);

      // The child pauses: the parent's film pauses at the same moment.
      // The bar hides itself while playing; this is the same click on the same button.
      await child.page.getByRole('button', { name: 'Pause' }).dispatchEvent('click');
      await expect.poll(() => videoPaused(parent.page)).toBe(true);
      // Both settle on the same frame (the parent's film is moved to where the child paused).
      await expect
        .poll(async () => {
          const [pa, pb] = await Promise.all([videoTime(parent.page), videoTime(child.page)]);
          return Math.abs(pa - pb);
        }, { timeout: 10_000 })
        .toBeLessThan(0.75);
      const pb = await videoTime(child.page);

      // The parent skips ahead 10 seconds: the child's film jumps too.
      await parent.page.getByRole('button', { name: 'Forward 10 seconds' }).dispatchEvent('click');
      await expect.poll(() => videoTime(child.page)).toBeGreaterThan(pb + 8);
      await parent.page.screenshot({ path: test.info().outputPath('call-03-movie-parent.png') });
      await child.page.screenshot({ path: test.info().outputPath('call-03-movie-child.png') });
    } finally {
      await closePeers([parent, child]);
    }
  });
});

/**
 * KidSpace safety proofs (docs/kidspace/PROOF.md: SAFE-02, SAFE-03, SAFE-05, PAR-02).
 *
 * The backend runs with ARIA 3 on and ARIA3_TEST_STUB=true (CI and local only:
 * the app refuses to start with it anywhere else). The stub stands in for
 * Claude: it allows ordinary messages and behaves as if Claude is down for any
 * message containing OUTAGE, so the hold can be proved end to end. The
 * no-key path itself is proved in backend/tests/security/test_child_message_hold.py.
 */
import { expect, test } from '@playwright/test';
import { api, childLogin, parentToken, seed, signInChild, stamp, type Seed } from './helpers';

/** backend: app.core.config.ARIA3_TEST_OUTAGE_MARKER */
const OUTAGE = '[aria-test:offline]';
const API_V1 = (process.env.E2E_API_URL || 'http://localhost:8000').replace(/\/$/, '') + '/api/v1';
const FILM = 'Big Buck Bunny';

interface SafetySeed {
  pending_contact: { id: string; name: string };
  blocked_contact: { id: string; name: string };
  no_calls_contact: { id: string; name: string };
  other_family_contact: { id: string; name: string };
}

let s: Seed;
let safety: SafetySeed;
test.beforeAll(() => {
  s = seed();
  safety = (s as Seed & { safety: SafetySeed }).safety;
  expect(safety, 'seed has the safety contacts (re-run seed_local_kidspace)').toBeTruthy();
});

test.describe('KidSpace safety proof', () => {
  test('SAFE-02 a message to a child is held when the check cannot run (family messaging and Circle chat)', async ({ page }) => {
    const parent = await parentToken(s);
    const thread = `/family-messaging/threads/${s.child.id}/messages`;

    // Family messaging: held with 503 + Retry-After, and never stored.
    const heldText = stamp('Pick-up moved to 4') + ' ' + OUTAGE;
    const res = await fetch(`${API_V1}${thread}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parent}` },
      body: JSON.stringify({ content: heldText }),
    });
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('60');
    expect((await res.json()).code).toBe('message_held_for_check');

    // The same parent's ordinary message is checked and delivered (so the 503 is the hold).
    const okText = stamp('Pick-up is at 3');
    expect((await api(thread, { method: 'POST', token: parent, body: { content: okText } })).status).toBe(201);

    const parentView = JSON.stringify((await api(thread, { token: parent })).data);
    expect(parentView).toContain(okText);
    expect(parentView).not.toContain(heldText);
    const child = await childLogin(s);
    const childView = JSON.stringify((await api(thread, { token: child.access_token })).data);
    expect(childView).toContain(okText);
    expect(childView).not.toContain(heldText);

    // Circle chat, adult to child: held the same way.
    const circleHeld = stamp('Circle hello') + ' ' + OUTAGE;
    const circleBody = (content: string) => ({ child_id: s.child.id, recipient_id: s.child.id, recipient_type: 'child', content });
    const held = await api('/circle-messages/from-parent', { method: 'POST', token: parent, body: circleBody(circleHeld) });
    expect(held.status).toBe(503);
    expect(JSON.stringify(held.data)).toContain('message_held_for_check');
    expect((await api('/circle-messages/from-parent', { method: 'POST', token: parent, body: circleBody(stamp('Circle hello')) })).status).toBe(201);

    // The child never sees the held text.
    await signInChild(page, s);
    await page.goto('/my-circle/child/messages');
    await expect(page.getByText(okText)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(heldText.split(' [')[0])).toHaveCount(0);
  });

  test('SAFE-03 a child can only call contacts their parents allowed (both call paths)', async () => {
    const child = (await childLogin(s)).access_token;
    const kidcoms = (contact_id: string, session_type = 'video_call') =>
      api('/kidcoms/sessions/child/create', { method: 'POST', token: child, body: { contact_type: 'circle', contact_id, session_type } });
    const circle = (circle_contact_id: string) =>
      api('/circle-calls/initiate', { method: 'POST', token: child, body: { circle_contact_id, child_id: s.child.id, call_type: 'video' } });

    const refused: [string, string, number][] = [
      ['waiting for approval', safety.pending_contact.id, 403],
      ['blocked', safety.blocked_contact.id, 404],
      ['another family', safety.other_family_contact.id, 404],
      ['calls switched off', safety.no_calls_contact.id, 403],
    ];
    for (const [why, id, kidcomsStatus] of refused) {
      const k = await kidcoms(id);
      expect(k.status, `KidComs call, ${why}: ${JSON.stringify(k.data)}`).toBe(kidcomsStatus);
      const c = await circle(id);
      expect(c.status, `Circle call, ${why}: ${JSON.stringify(c.data)}`).toBe(403);
    }
    expect((await kidcoms(safety.no_calls_contact.id, 'voice_call')).status).toBe(403);

    // The approved contact passes every permission check and only stops at
    // making the video room (no Daily key here): 503 / 400, never 403 or 404.
    const ok = await kidcoms(s.contact.id);
    expect(ok.status, JSON.stringify(ok.data)).toBe(503);
    expect(JSON.stringify(ok.data)).toMatch(/video room/i);
    const okCircle = await circle(s.contact.id);
    expect([400, 503], JSON.stringify(okCircle.data)).toContain(okCircle.status);
  });

  test('SAFE-05 a contact the parents have not approved can neither chat nor call', async () => {
    const child = (await childLogin(s)).access_token;
    const chat = (recipient_id: string) => api('/circle-messages/', {
      method: 'POST', token: child,
      body: { child_id: s.child.id, recipient_id, recipient_type: 'circle_contact', content: stamp('hi') },
    });
    const pending = await chat(safety.pending_contact.id);
    expect(pending.status, JSON.stringify(pending.data)).toBe(403);
    expect(JSON.stringify(pending.data)).toMatch(/approved/i);
    expect((await chat(safety.blocked_contact.id)).status).toBe(403);
    expect((await chat(safety.other_family_contact.id)).status).toBe(403);
    // The approved contact can be messaged (KS-04 proves it in the UI).
    expect((await chat(s.contact.id)).status).toBe(201);

    const call = await api('/kidcoms/sessions/child/create', {
      method: 'POST', token: child, body: { contact_type: 'circle', contact_id: safety.pending_contact.id },
    });
    expect(call.status).toBe(403);
    const circleCall = await api('/circle-calls/initiate', {
      method: 'POST', token: child, body: { circle_contact_id: safety.pending_contact.id, child_id: s.child.id, call_type: 'video' },
    });
    expect(circleCall.status).toBe(403);
    expect(JSON.stringify(circleCall.data)).toMatch(/approve/i);
  });

  test('PAR-02 a title the parents hide is refused to the child and not listed', async ({ page }) => {
    const parent = await parentToken(s);
    const settingsPath = `/kidcoms/settings/${s.family_file_id}`;
    const before = await api(settingsPath, { token: parent });
    expect(before.status).toBe(200);
    const original: string[] = before.data.blocked_media_ids ?? [];
    const movieId = s.movies[FILM];

    // Shown before it is hidden (so "not listed" below means something).
    await signInChild(page, s);
    await page.goto('/my-circle/child/movies');
    await expect(page.getByText(FILM).first()).toBeVisible({ timeout: 60_000 });

    try {
      const put = await api(settingsPath, { method: 'PUT', token: parent, body: { blocked_media_ids: [...original, movieId, s.book_id] } });
      expect(put.status).toBe(200);

      const child = (await childLogin(s)).access_token;
      const movies = await api('/kidspace/movies?limit=50', { token: child });
      expect(movies.status).toBe(200);
      expect(JSON.stringify(movies.data)).not.toContain(movieId);
      const books = await api('/kidspace/books?limit=50', { token: child });
      expect(JSON.stringify(books.data)).not.toContain(s.book_id);

      for (const [kind, id] of [['movie', movieId], ['book', s.book_id]]) {
        const start = await api('/kidspace/playback/start', { method: 'POST', token: child, body: { kind, id } });
        expect(start.status, `${kind} playback`).toBe(403);
        expect(JSON.stringify(start.data)).toContain('hidden');
      }

      await page.reload();
      await expect(page.getByText(/movie/i).first()).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText(FILM)).toHaveCount(0, { timeout: 30_000 });
      await page.goto(`/my-circle/child/movies/${movieId}`);
      await expect(page.getByRole('button', { name: 'Play video' })).toHaveCount(0, { timeout: 30_000 });
    } finally {
      await api(settingsPath, { method: 'PUT', token: parent, body: { blocked_media_ids: original } });
    }
  });
});

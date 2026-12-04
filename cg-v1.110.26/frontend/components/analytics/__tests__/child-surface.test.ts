import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isChildSurface, CHILD_SURFACE_ROUTES } from '../child-surface';

const CHILD = [
  '/my-circle/child',
  '/my-circle/child/',
  '/my-circle/child/dashboard',
  '/my-circle/child/movies/abc-123',
  '/my-circle/child/arcade/connect-four',
  '/my-circle/child/circle-call/sess-1',
  '/my-circle/contact',
  '/my-circle/contact/call',
  '/my-circle/contact/chat/child-9',
  '/my-circle/contact/circle-call/sess-2',
  '/my-circle/abc-contact/chat',
  '/kidcoms',
  '/kidcoms/sess-1',
  '/kidcoms/circle',
  '/family-files/ff1/kidcoms',
  '/family-files/ff1/kidcoms/session/s1',
  '/family-files/ff1/my-circle/messages/c1/k1',
  '/family-files/ff1/circle-calls',
  '/family-files/ff1/read/book1',
  '/family-files/ff1/children/c1/cubbie',
  '/cases/case1/children/c1',
  '/messages/child/c1',
  '/wallet/child/c1',
  '/supervision/s1',
  // query strings, hashes, absolute URLs, case and encoding
  '/my-circle/child/chat?contact=1#bottom',
  'https://www.find-commonground.com/kidcoms/abc?x=1',
  '/My-Circle/Child/Dashboard',
  '/my-circle/%63hild/dashboard',
  '//my-circle//child//dashboard',
];

const NOT_CHILD = [
  '/',
  '/my-circle', // marketing page for grandparents
  '/my-circle/accept-invite',
  '/my-circle/reset-password',
  '/kidspace', // marketing
  '/kids-com',
  '/help/guides/kidspace',
  '/dashboard',
  '/messages',
  '/messages/call',
  '/wallet',
  '/family-files/ff1',
  '/family-files/ff1/child-support',
  '/superadmin/kidspace/media',
  '/kidcomsx', // prefix lookalike
  '/my-circle/childish',
  'https://www.find-commonground.com/pricing?ref=kidcoms',
];

test('child surfaces are detected', () => {
  for (const p of CHILD) assert.equal(isChildSurface(p), true, p);
});

test('parent and marketing routes are not child surfaces', () => {
  for (const p of NOT_CHILD) assert.equal(isChildSurface(p), false, p);
});

test('fails closed on a missing path', () => {
  assert.equal(isChildSurface(null), true);
  assert.equal(isChildSurface(undefined), true);
});

test('every listed route is matched by its own pattern', () => {
  for (const route of CHILD_SURFACE_ROUTES) {
    const sample = route.replace(/\/\*\*$/, '').replace(/\[[^\]]+\]/g, 'x1');
    assert.equal(isChildSurface(sample), true, route);
  }
});

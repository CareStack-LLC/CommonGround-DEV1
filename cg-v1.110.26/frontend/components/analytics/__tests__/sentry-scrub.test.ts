import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrubSentryEvent, stripQuery } from '../sentry-scrub';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function sampleEvent(url: string): Record<string, any> {
  return {
    user: { id: 'u1', email: 'a@b.c', ip_address: '203.0.113.9' },
    request: {
      url: `${url}?token=secret#frag`,
      query_string: 'token=secret',
      cookies: { sid: 'x' },
      headers: { 'User-Agent': 'UA', Referer: 'https://x/?childId=1', Cookie: 'sid=x' },
      env: { REMOTE_ADDR: '203.0.113.9' },
    },
    breadcrumbs: [
      { category: 'navigation', data: { from: '/a?x=1', to: '/b?y=2' } },
      { category: 'fetch', data: { url: 'https://api/x?childId=1', method: 'GET' } },
      { category: 'ui.click', message: 'button.play' },
      { category: 'sentry.event', level: 'info' },
    ],
    spans: [{ description: 'GET https://api.example.com/v1/x?childId=9', data: { 'http.query': '?childId=9', url: '/v1/x?childId=9' } }],
  };
}

test('stripQuery drops query and fragment', () => {
  assert.equal(stripQuery('https://a.b/c?d=1#e'), 'https://a.b/c');
  assert.equal(stripQuery('/c#e'), '/c');
  assert.equal(stripQuery(undefined), undefined);
});

test('every event loses user, IP, cookies, headers and query strings', () => {
  const e = scrubSentryEvent(sampleEvent('https://www.x.com/dashboard'), { pagePath: '/dashboard' });
  assert.deepEqual(e.user, { ip_address: null });
  assert.equal(e.request.url, 'https://www.x.com/dashboard');
  assert.equal('query_string' in e.request, false);
  assert.equal('cookies' in e.request, false);
  assert.deepEqual(e.request.headers, { 'User-Agent': 'UA' });
  assert.equal('REMOTE_ADDR' in e.request.env, false);
  // parent page keeps breadcrumbs, minus their query strings
  assert.equal(e.breadcrumbs.length, 4);
  assert.deepEqual(e.breadcrumbs[0].data, { from: '/a', to: '/b' });
  assert.equal(e.breadcrumbs[1].data.url, 'https://api/x');
  assert.equal(e.spans[0].description, 'GET https://api.example.com/v1/x');
  assert.equal('http.query' in e.spans[0].data, false);
  assert.equal(e.spans[0].data.url, '/v1/x');
});

test('child-surface events lose breadcrumbs with URLs or text', () => {
  const e = scrubSentryEvent(sampleEvent('https://www.x.com/my-circle/child/chat'), {
    pagePath: '/my-circle/child/chat',
  });
  assert.deepEqual(
    e.breadcrumbs.map((b: { category: string }) => b.category),
    ['sentry.event'],
  );
  assert.equal(e.tags.child_surface, 'true');
});

test('child surface is detected from the request URL when no page path is given', () => {
  const e = scrubSentryEvent(sampleEvent('https://www.x.com/kidcoms/s1'));
  assert.equal(e.breadcrumbs.length, 1);
});

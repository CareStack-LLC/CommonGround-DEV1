'use client';

/**
 * The site's CSP forbids framing (frame-ancestors 'none'), so the two players
 * open in separate tabs of the same browser; they talk over a
 * BroadcastChannel standing in for the Daily call.
 */
export function HarnessShell() {
  return (
    <main className="p-6 space-y-4 max-w-xl">
      <h1 className="text-xl font-bold">Watch Together harness (dev only)</h1>
      <p>Open both in the same browser. The presenter starts the test video; the follower joins it.</p>
      <ul className="list-disc pl-6 space-y-2">
        <li>
          <a className="underline" href="/dev/watch-together/peer?id=parent-a&role=presenter" target="_blank">
            Parent (presenter)
          </a>
        </li>
        <li>
          <a className="underline" href="/dev/watch-together/peer?id=child-b&role=follower" target="_blank">
            Child (follower)
          </a>
        </li>
      </ul>
      <p className="text-sm">Reload a tab to test a late join; use “simulate leaving” to test the presenter dropping.</p>
    </main>
  );
}

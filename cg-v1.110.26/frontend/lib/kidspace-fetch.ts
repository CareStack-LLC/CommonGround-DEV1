/**
 * Fetch for KidSpace media (movies, books, authors).
 *
 * The API filters titles by the child's real age only when it receives the
 * child's token. Without it every approved title went to every child, so
 * always send it when a child is signed in on this device.
 */
export function kidspaceFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let token: string | null = null;
  try {
    token = typeof window !== 'undefined' ? localStorage.getItem('child_token') : null;
  } catch {
    token = null; // storage unavailable (private mode)
  }
  const headers = new Headers(init.headers);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(url, { ...init, headers });
}

/**
 * Fetch for KidSpace media (movies, books, authors).
 *
 * The API filters titles by the child's real age only when it knows which
 * child is asking. Without that every approved title went to every child, so
 * always send the child's session when one is signed in on this device. The
 * session is an HttpOnly cookie (JS never sees the token), sent with
 * `credentials: 'include'`.
 */
export function kidspaceFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, credentials: 'include' });
}

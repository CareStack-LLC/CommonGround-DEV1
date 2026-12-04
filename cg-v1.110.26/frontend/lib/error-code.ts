/**
 * Read the machine code from an API error body.
 *
 * The backend's HTTPException handler sends a refusal code as a top-level
 * `code` (e.g. `{ detail: "Time's up for today", code: "time_up" }`). Some
 * endpoints answer with their own JSON body in the same shape (circle chat's
 * `message_blocked`). Older shapes are still read: a `detail` object with a
 * `code`, or a bare string `detail` that IS the code (e.g.
 * `parental_consent_required`).
 */
export function errorCodeFromBody(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const b = body as { code?: unknown; detail?: unknown };
  if (typeof b.code === 'string' && b.code) return b.code;
  if (b.detail && typeof b.detail === 'object') {
    const code = (b.detail as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

/** True when the body carries `code` either as the code or as the bare detail. */
export function bodyHasCode(body: unknown, code: string): boolean {
  if (errorCodeFromBody(body) === code) return true;
  return !!body && typeof body === 'object' && (body as { detail?: unknown }).detail === code;
}

/**
 * The harness is for development. A production build serves it only when the
 * server is started with ENABLE_DEV_HARNESS=1 (the KidSpace proof suite in CI
 * does this for CALL-03); the deployed site never sets it, so there it is 404.
 * Read at request time (the pages are dynamic), never baked into the build.
 */
export function harnessEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.ENABLE_DEV_HARNESS === '1';
}

// The admin's front door.
//
// One rule, applied in src/middleware.ts before any admin page or admin API
// route runs: everything under /admin and /api/admin needs a signed-in user
// unless it is named in PUBLIC below. A new route is therefore locked the day
// it is created, whether or not it remembers to check auth itself.
//
// The per-route isEditor/isAdmin checks stay. This is the outer lock, not a
// replacement for the inner ones: who may do what is decided there.

export type GateDecision =
  { action: 'allow' } | { action: 'login'; location: string } | { action: 'deny'; status: 401; error: string };

/**
 * Admin addresses reachable signed out. None: sign-in (/login), sign-out and
 * the keep-alive all live outside the admin area. Adding one needs the owner's
 * say-so and a line in tests/admin-gate.test.js.
 */
export const PUBLIC: ReadonlySet<string> = new Set<string>();

/**
 * The path as the router will see it: percent-decoded, lower-cased, single
 * slashes and no trailing slash. Without this, "/%61dmin" or "/Admin/" could
 * walk around a rule written for "/admin".
 */
function normalise(pathname: string): string {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Malformed escapes: judge the raw text. It will not match a real route.
  }
  return (
    path
      .toLowerCase()
      .replace(/\/{2,}/g, '/')
      .replace(/\/+$/, '') || '/'
  );
}

const under = (path: string, root: string): boolean => path === root || path.startsWith(`${root}/`);

/** True for /admin, /admin/..., /api/admin and /api/admin/... and nothing else. */
export function isAdminArea(pathname: string): boolean {
  const path = normalise(pathname);
  return under(path, '/admin') || under(path, '/api/admin');
}

/** Decide what happens to a request for an admin address. */
export function adminGate(pathname: string, search: string, signedIn: boolean): GateDecision {
  const path = normalise(pathname);
  if (signedIn || PUBLIC.has(path)) return { action: 'allow' };
  if (under(path, '/api/admin')) return { action: 'deny', status: 401, error: 'Not signed in' };
  return { action: 'login', location: `/login?redirect=${encodeURIComponent(pathname + search)}` };
}

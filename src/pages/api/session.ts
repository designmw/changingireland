export const prerender = false;

import type { APIRoute } from 'astro';

/**
 * Keep-alive for idle sign-out. The middleware has already looked up (and, by
 * doing so, extended) the session before this runs, so all that is left is to
 * say whether one exists. AdminBar's idle watcher calls this while the editor
 * is active; a 401 tells it the session has gone and it should leave.
 */
export const POST: APIRoute = ({ locals }) =>
  new Response(null, { status: locals.user ? 204 : 401, headers: { 'Cache-Control': 'no-store' } });

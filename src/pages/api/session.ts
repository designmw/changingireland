export const prerender = false;

import type { APIRoute } from 'astro';

/**
 * Keep-alive for idle sign-out. The middleware has already looked up (and, by
 * doing so, extended) the session before this runs, so all that is left is to
 * say whether one exists. AdminBar's idle watcher calls this while the editor
 * is active; a 401 tells it the session has gone, so it asks the editor to sign
 * in again without leaving the page. A 503 means the check itself failed.
 */
export const POST: APIRoute = ({ locals }) =>
  new Response(null, {
    status: locals.user ? 204 : locals.sessionError ? 503 : 401,
    headers: { 'Cache-Control': 'no-store' },
  });

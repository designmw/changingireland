export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, getSessionId, destroySession, clearSessionCookies, safePath } from '~/lib/auth';

/**
 * POST only. A GET logout lets any other website sign an editor out with a
 * link or <img>, which in turn makes phishing-style "please sign in again"
 * tricks much easier. Astro's origin check rejects cross-site POSTs.
 */
export const POST: APIRoute = async ({ cookies, redirect, url }) => {
  const sessionId = getSessionId(cookies);
  console.log(`logout: ${url.searchParams.get('reason') === 'idle' ? 'idle' : 'button'}`);
  if (sessionId) {
    try {
      const db = await getDb();
      if (db) await destroySession(db, sessionId);
    } catch {
      // session table missing — nothing to destroy
    }
  }
  clearSessionCookies(cookies);
  // Idle sign-out lands on the login page with an explanation, and returns the
  // editor to where they were once they sign back in.
  if (url.searchParams.get('reason') === 'idle') {
    const safe = safePath(url.searchParams.get('redirect'), url, '');
    return redirect(`/login?reason=idle${safe ? `&redirect=${encodeURIComponent(safe)}` : ''}`, 302);
  }
  return redirect('/', 302);
};

// Old bookmarks / links: don't sign out, just go home.
export const GET: APIRoute = ({ redirect }) => redirect('/', 302);

import { defineMiddleware } from 'astro:middleware';
import { getDb, getSessionId, getSessionUser } from '~/lib/auth';

/**
 * Security headers.
 *
 * These have to be set here, not in `public/_headers`. That file is applied by
 * Cloudflare's static-asset layer, and almost nothing on this site is a static
 * asset: every page is `prerender = false` and rendered by the Worker, so an
 * asset-layer rule never sees it. Before this, a request for `/robots.txt` came
 * back with the full set and a request for `/` came back with none of them —
 * meaning /login and /admin were framable by anyone. `_headers` is kept as the
 * asset-layer half of the same policy; keep the two in step.
 */
const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  // No `includeSubDomains`: it would apply to every changingireland.ie
  // subdomain, including any legacy mail//webmail host still on plain HTTP,
  // and the commitment lasts a year in browsers that have seen it. Add it
  // (and `preload`) once every subdomain is confirmed HTTPS-only.
  'Strict-Transport-Security': 'max-age=31536000',
};

/**
 * Content-Security-Policy.
 *
 * `script-src` needs 'unsafe-inline': Astro's ClientRouter, BasicScripts, and
 * the consent/analytics snippets are all inline, and there is no nonce plumbed
 * through the components to hash against. So this is not the XSS backstop —
 * server-side sanitising in src/lib/sanitize.ts is. What it does buy is
 * frame-ancestors (clickjacking, and unlike X-Frame-Options it is the directive
 * browsers still honour), form-action (a stolen form can't post credentials
 * off-origin), base-uri (no <base> hijack of every relative URL), and
 * object-src (no legacy plugin embeds).
 *
 * Third-party origins, all of them already used by the site: googletagmanager
 * (GA, gated behind consent), challenges.cloudflare.com (Turnstile on the
 * contact form), maps.google.com (footer map), youtube-nocookie (click-to-play
 * embeds on /videos, and article embeds allowed by the sanitiser).
 */
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://challenges.cloudflare.com",
  'frame-src https://www.youtube-nocookie.com https://www.youtube.com https://player.vimeo.com https://open.spotify.com https://w.soundcloud.com https://maps.google.com https://www.google.com https://challenges.cloudflare.com',
  "media-src 'self' https:",
  'upgrade-insecure-requests',
].join('; ');

function withSecurityHeaders(response: Response): Response {
  // Some responses arrive with an immutable headers guard — notably anything
  // built by `Response.redirect()`. Calling .set() on those throws
  // "Can't modify immutable headers", and Astro swallows the exception into a
  // bare 404, so the redirect silently becomes a dead end. Rebuild the
  // response in that case; `new Response(body, init)` gives mutable headers.
  //
  // Worth keeping: this is easy to reintroduce, because it only shows up on
  // the redirect paths, and only once a header is actually set here.
  let out = response;
  try {
    out.headers.set('X-Content-Type-Options', SECURITY_HEADERS['X-Content-Type-Options']);
  } catch {
    out = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers(response.headers),
    });
  }

  for (const [name, value] of Object.entries(SECURITY_HEADERS)) out.headers.set(name, value);
  // Skipped in `astro dev`: Vite's HMR client uses inline eval and websockets
  // that a policy this tight would block, and dev is not the thing being
  // protected.
  if (!import.meta.env.DEV) out.headers.set('Content-Security-Policy', CSP);
  return out;
}

/**
 * 301s for WordPress URL shapes that changed in the rebuild. Post URLs did NOT
 * change (root-level slugs), but WP's /page/N/ pagination is now ?page=N, and
 * the WP feeds live at /rss.xml.
 */
function legacyRedirect(url: URL): string | null {
  const p = url.pathname.replace(/\/+$/, '');

  // /category/x/page/3 and /tag/x/page/3 -> /category/x?page=3
  let m = p.match(/^(\/(?:category|tag)\/[^/]+)\/page\/(\d+)$/);
  if (m) return Number(m[2]) > 1 ? `${m[1]}?page=${m[2]}` : m[1];

  // Site-wide index pagination /page/3 -> /news?page=3
  m = p.match(/^\/page\/(\d+)$/);
  if (m) return Number(m[1]) > 1 ? `/news?page=${m[1]}` : '/news';

  // Feeds: /feed, /comments/feed, /category/x/feed -> /rss.xml
  if (p === '/feed' || p.endsWith('/feed')) return '/rss.xml';

  return null;
}

export const onRequest = defineMiddleware(async (context, next) => {
  // Plain-HTTP requests reached the Worker and were served as-is (Cloudflare's
  // "Always Use HTTPS" was off), so a visit on http:// — including the login
  // form — travelled unencrypted, and HSTS (which browsers ignore over http)
  // never took effect. Upgrade here too, so this holds whatever the zone
  // setting is.
  if (context.url.protocol === 'http:' && context.url.hostname.endsWith('changingireland.ie')) {
    const secure = new URL(context.url);
    secure.protocol = 'https:';
    return withSecurityHeaders(context.redirect(secure.toString(), 301));
  }

  const redirectTo = legacyRedirect(context.url);
  if (redirectTo) return withSecurityHeaders(context.redirect(redirectTo, 301));

  context.locals.user = null;

  // Dev-only auth bypass: /admin opens without logging in. import.meta.env.DEV
  // is false in production builds, so this never ships. Add ?nobypass=1 to any
  // URL to see the real logged-out experience locally.
  // Belt and braces: even if a build ever ships with DEV=true (e.g. a stray
  // NODE_ENV=development), the bypass still only answers on a local hostname.
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(context.url.hostname);
  if (import.meta.env.DEV && local && !context.url.searchParams.has('nobypass')) {
    context.locals.user = {
      id: 0,
      email: 'dev@changingireland.ie',
      username: 'devbypass',
      first_name: 'Dev',
      last_name: 'Preview',
    };
    return withSecurityHeaders(await next());
  }
  const db = await getDb();
  if (db) {
    const sessionId = getSessionId(context.cookies);
    if (sessionId) {
      try {
        context.locals.user = await getSessionUser(db, sessionId);
      } catch {
        // table missing (migrations not applied yet) — treat as logged out
      }
    }
  }
  return withSecurityHeaders(await next());
});

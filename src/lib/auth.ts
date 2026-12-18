import type { AstroCookies } from 'astro';

export interface User {
  id: number;
  email: string;
  username: string;
  first_name: string;
  last_name: string;
}

export const displayName = (u: User) => `${u.first_name} ${u.last_name}`.trim();

/**
 * The D1 binding, resolved lazily so this module can also be loaded during
 * prerendering in Node (where the `cloudflare:workers` scheme doesn't exist).
 * Returns undefined outside the Workers runtime.
 */
export async function getDb(): Promise<D1Database | undefined> {
  // Import via a variable specifier (same pattern as api/contact.ts) so Vite
  // never tries to resolve the Workers-only module in Node.
  const spec = 'cloudflare:workers';
  const cfMod = await import(/* @vite-ignore */ spec).catch(() => ({}) as Record<string, unknown>);
  const env = (cfMod as { env?: unknown }).env as { DB?: D1Database } | undefined;
  return env?.DB;
}

/** A Cloudflare rate-limiting binding (see wrangler.jsonc). */
export interface RateLimiter {
  limit: (opts: { key: string }) => Promise<{ success: boolean }>;
}

/**
 * Resolve a rate-limiting binding by name. Absent in local `astro dev`, where
 * callers should treat a missing limiter as "allow" so the form still works.
 */
export async function getRateLimiter(name: string): Promise<RateLimiter | undefined> {
  const spec = 'cloudflare:workers';
  const cfMod = await import(/* @vite-ignore */ spec).catch(() => ({}) as Record<string, unknown>);
  const env = (cfMod as { env?: Record<string, unknown> }).env;
  const binding = env?.[name] as RateLimiter | undefined;
  return typeof binding?.limit === 'function' ? binding : undefined;
}

/** The R2 bucket for magazine PDFs, covers, and post images. */
export async function getUploads(): Promise<R2Bucket | undefined> {
  const spec = 'cloudflare:workers';
  const cfMod = await import(/* @vite-ignore */ spec).catch(() => ({}) as Record<string, unknown>);
  const env = (cfMod as { env?: unknown }).env as { UPLOADS?: R2Bucket } | undefined;
  return env?.UPLOADS;
}

const SESSION_COOKIE = 'ci_session';
const NAME_COOKIE = 'ci_name';
const SESSION_DAYS = 30;
/**
 * Idle sign-out. A session's `expires_at` is a sliding deadline: it starts at
 * now + IDLE_MINUTES and is pushed forward on every authenticated request, so
 * a session dies after four hours with no activity. The browser half (AdminBar's
 * idle watcher) pings while the editor is typing or moving the mouse, so a long
 * edit with no page loads doesn't count as idle, and redirects to logout once
 * that time is up. SESSION_DAYS stays as the cookie lifetime only.
 */
export const IDLE_MINUTES = 240;
const IDLE_MS = IDLE_MINUTES * 60_000;
/** Only rewrite expires_at once it has drifted this far, to keep D1 writes down. */
const BUMP_EVERY_MS = 60_000;
/**
 * DO NOT RAISE THIS. 100,000 is the hard ceiling the Workers runtime allows:
 *
 *   NotSupportedError: Pbkdf2 failed: iteration counts above 100000 are not
 *   supported (requested 600000).
 *
 * OWASP asks for 600,000, and it was briefly set to that on the strength of a
 * Node benchmark (~40ms, comfortably inside the CPU budget). Node is not the
 * runtime this ships to: workerd rejects the call outright, so every login
 * against a hash written at that count threw, and Astro turned the exception
 * into an empty 404 — the sign-in button appeared to do nothing.
 *
 * The count is stored inside each hash, so if the platform limit ever rises,
 * raising this is safe: old hashes keep verifying at the count they were made
 * with, and `needsRehash` upgrades each account on its next successful login.
 */
const PBKDF2_ITERATIONS = 100_000;

// ---------- password hashing (PBKDF2-SHA256, WebCrypto — Workers-compatible) ----------

const toHex = (buf: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

const fromHex = (hex: string) => new Uint8Array(hex.match(/.{2}/g)!.map((b) => parseInt(b, 16)));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    256
  );
  return toHex(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${hash}`;
}

/**
 * True when `stored` was hashed with fewer rounds than we now require, so the
 * caller should re-hash the (already verified) plaintext and save it. Lets the
 * cost factor move up without a forced password reset for everyone.
 */
export function needsRehash(stored: string): boolean {
  const [scheme, iterStr] = stored.split('$');
  return scheme !== 'pbkdf2' || Number(iterStr) < PBKDF2_ITERATIONS;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iterStr, saltHex, expected] = stored.split('$');
  if (scheme !== 'pbkdf2') return false;
  const actual = await pbkdf2(password, fromHex(saltHex), Number(iterStr));
  // constant-time compare
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/**
 * A precomputed hash of a random throwaway password, verified against when a
 * login names an account that doesn't exist. Makes "no such user" cost the
 * same PBKDF2 time as "wrong password", so response timing can't be used to
 * discover which usernames/emails are real.
 */
export const DUMMY_HASH =
  'pbkdf2$100000$5a1bd0e6f1c3a27a9e4b8c2d7f6e1a03$3f0c9a7d2b8e41c56f7a9d0e2b4c6a8e1f3d5b7c9e0a2c4e6f8b1d3f5a7c9e0b';

/**
 * Same-origin path from an untrusted `?redirect=` value, else `fallback`.
 * Resolving against the current URL (rather than string checks) catches every
 * trick that leaves the site: `//evil`, `/\evil`, `https:evil`, tabs/newlines.
 */
export function safePath(raw: string | null | undefined, base: URL, fallback = '/admin'): string {
  if (!raw) return fallback;
  try {
    const u = new URL(raw, base);
    return u.origin === base.origin ? u.pathname + u.search + u.hash : fallback;
  } catch {
    return fallback;
  }
}

// ---------- sessions ----------

export async function createSession(db: D1Database, userId: number): Promise<string> {
  const id = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = Date.now() + IDLE_MS;
  await db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').bind(id, userId, expiresAt).run();
  return id;
}

export async function getSessionUser(db: D1Database, sessionId: string): Promise<User | null> {
  const row = await db
    .prepare(
      'SELECT u.id, u.email, u.username, u.first_name, u.last_name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?'
    )
    .bind(sessionId)
    .first<User & { expires_at: number }>();
  // Reasons are logged (no names or emails) so an unexpected sign-out can be traced.
  if (!row) {
    console.log('session rejected: not found');
    return null;
  }
  const now = Date.now();
  if (row.expires_at < now) {
    console.log(`session rejected: expired, user ${row.id}, ${Math.round((now - row.expires_at) / 60_000)} min ago`);
    await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
    return null;
  }
  // Slide the idle deadline forward. Sessions created before idle sign-out
  // existed carry a 30-day expiry; this clamps them down too.
  const target = now + IDLE_MS;
  if (Math.abs(target - row.expires_at) > BUMP_EVERY_MS) {
    // A failed write mustn't sign out someone whose session is still valid.
    try {
      await db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').bind(target, sessionId).run();
    } catch (e) {
      console.error('session extend failed', e instanceof Error ? e.message : e);
    }
  }
  return { id: row.id, email: row.email, username: row.username, first_name: row.first_name, last_name: row.last_name };
}

export async function destroySession(db: D1Database, sessionId: string): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
}

// ---------- cookies ----------

export function setSessionCookies(cookies: AstroCookies, sessionId: string, displayName: string) {
  const maxAge = SESSION_DAYS * 86_400;
  cookies.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
  // Non-HttpOnly display cookie: lets static pages personalise the UI client-side.
  cookies.set(NAME_COOKIE, encodeURIComponent(displayName), {
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
}

export function clearSessionCookies(cookies: AstroCookies) {
  cookies.delete(SESSION_COOKIE, { path: '/' });
  cookies.delete(NAME_COOKIE, { path: '/' });
}

export function getSessionId(cookies: AstroCookies): string | undefined {
  return cookies.get(SESSION_COOKIE)?.value;
}

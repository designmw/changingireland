import { afterEach, describe, expect, it, vi } from 'vitest';
const { getDb, getSessionId, getSessionUser } = vi.hoisted(() => ({
  getDb: vi.fn(),
  getSessionId: vi.fn(),
  getSessionUser: vi.fn(),
}));
vi.mock('~/lib/auth', () => ({ getDb, getSessionId, getSessionUser }));
vi.mock('astro:middleware', () => ({ defineMiddleware: (fn) => fn }));
import { onRequest } from '~/middleware';
import { PUBLIC, adminGate, isAdminArea } from '~/lib/cms/admin-gate';
import { readdirSync } from 'node:fs';

/** Every admin address that exists as a file under src/pages. */
const routes = ['admin', 'api/admin'].flatMap((root) =>
  readdirSync(`src/pages/${root}`, { recursive: true })
    .filter((file) => /\.(astro|ts)$/.test(file))
    .map((file) => `/${root}/${file.replace(/\.(astro|ts)$/, '').replace(/(^|\/)index$/, '')}`)
);

async function signedOut(path, method = 'GET') {
  vi.stubEnv('DEV', false);
  getDb.mockResolvedValue({});
  getSessionId.mockReturnValue(undefined);
  const url = new URL(`https://changingireland.ie${path}`);
  const next = vi.fn(async () => new Response('secret'));
  const response = await onRequest(
    {
      url,
      request: new Request(url, { method }),
      cookies: {},
      locals: {},
      redirect: (to, status) => Response.redirect(new URL(to, url), status),
    },
    next
  );
  return { response, next };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('admin gate', () => {
  it('has no admin address open to the public', () => {
    expect([...PUBLIC]).toEqual([]);
  });

  it.each(routes)('locks %s when signed out', async (route) => {
    for (const method of ['GET', 'POST']) {
      const { response, next } = await signedOut(route, method);
      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(route.startsWith('/api/') ? 401 : 302);
    }
  });

  it.each(['/Admin/', '/%61dmin/news', '//admin/news', '/API/admin/upload', '/admin/not-built-yet'])(
    'is not walked around by %s',
    async (path) => {
      const { next } = await signedOut(path);
      expect(next).not.toHaveBeenCalled();
    }
  );

  it('leaves the rest of the site alone', () => {
    for (const path of ['/', '/login', '/api/session', '/api/logout', '/administrator']) {
      expect(isAdminArea(path)).toBe(false);
    }
  });

  it('brings the editor back to the same page after signing in', () => {
    expect(adminGate('/admin/news/edit', '?id=5', false)).toEqual({
      action: 'login',
      location: '/login?redirect=%2Fadmin%2Fnews%2Fedit%3Fid%3D5',
    });
    expect(adminGate('/admin/news', '', true)).toEqual({ action: 'allow' });
  });
});

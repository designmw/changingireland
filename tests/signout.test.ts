import { afterEach, describe, expect, it, vi } from 'vitest';
const { getDb, getSessionId, getSessionUser } = vi.hoisted(() => ({
  getDb: vi.fn(),
  getSessionId: vi.fn(),
  getSessionUser: vi.fn(),
}));
vi.mock('~/lib/auth', () => ({ getDb, getSessionId, getSessionUser }));
vi.mock('astro:middleware', () => ({ defineMiddleware: (fn: unknown) => fn }));
import { onRequest } from '~/middleware';
import { POST } from '~/pages/api/session';
import { isSafeAdLink } from '~/lib/ads';

async function run(path: string) {
  const url = new URL(path, 'https://changingireland.ie');
  const locals: Record<string, unknown> = {};
  const next = vi.fn(async () =>
    path === '/api/session'
      ? ((await POST({ locals } as unknown as Parameters<typeof POST>[0])) as Response)
      : new Response('page')
  );
  const response = (await onRequest(
    { url, request: new Request(url), cookies: {}, locals } as unknown as Parameters<typeof onRequest>[0],
    next
  )) as Response;
  return { response, next };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('session check', () => {
  const signedIn = () => {
    vi.stubEnv('DEV', false);
    getDb.mockResolvedValue({});
    getSessionId.mockReturnValue('abc');
  };
  it('answers 401 only when the session has really gone', async () => {
    signedIn();
    getSessionUser.mockResolvedValue(null);
    expect((await run('/api/session')).response.status).toBe(401);
  });
  it('answers 503, not 401, when the database fails', async () => {
    signedIn();
    getSessionUser.mockRejectedValue(new Error('D1 is busy'));
    expect((await run('/api/session')).response.status).toBe(503);
  });
  it('does not bounce an editor to the login page on a database fault', async () => {
    signedIn();
    getSessionUser.mockRejectedValue(new Error('D1 is busy'));
    const { response, next } = await run('/admin/news/edit');
    expect(response.status).toBe(503);
    expect(next).not.toHaveBeenCalled();
  });
  it('never uses the page cache for a signed-in request', async () => {
    signedIn();
    getSessionUser.mockResolvedValue({ id: 1 });
    const match = vi.fn();
    const put = vi.fn();
    vi.stubGlobal('caches', { default: { match, put } });
    await run('/news');
    expect(match).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });
});

describe('ad links', () => {
  it.each(['//evil.com', '/\\evil.com', '/\t/evil.com', 'javascript:alert(1)'])('rejects %j', (link) => {
    expect(isSafeAdLink(link)).toBe(false);
  });
  it.each(['', '/contact', 'https://example.com'])('accepts %j', (link) => {
    expect(isSafeAdLink(link)).toBe(true);
  });
});

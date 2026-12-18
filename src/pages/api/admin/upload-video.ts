export const prerender = false;

import type { APIRoute } from 'astro';
import { isEditor } from '~/lib/admin';
import { getUploads } from '~/lib/auth';
import { MAX_VIDEO_BYTES, VIDEO_RULES, VIDEO_TYPES } from '~/lib/video';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Video upload for the article editor. The file is the raw request body, so it
 * streams into R2 without being held in the Worker's memory.
 */
export const POST: APIRoute = async (context) => {
  // Astro's own origin check only covers form content types.
  const origin = context.request.headers.get('origin');
  if (origin !== context.url.origin || !(await isEditor(context))) return json({ error: 'Not allowed' }, 403);
  const uploads = await getUploads();
  if (!uploads) return json({ error: 'Storage unavailable' }, 503);

  const type = context.request.headers.get('content-type') ?? '';
  const ext = VIDEO_TYPES[type];
  const size = Number(context.request.headers.get('content-length'));
  if (!ext || !context.request.body || !size) return json({ error: `Use ${VIDEO_RULES}` }, 400);
  if (size > MAX_VIDEO_BYTES) return json({ error: `Use ${VIDEO_RULES}` }, 413);

  const name = (context.url.searchParams.get('name') ?? '')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const now = new Date();
  const stamp = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
  const key = `uploads/video/${stamp}/${Date.now()}-${name || 'video'}.${ext}`;

  await uploads.put(key, context.request.body, { httpMetadata: { contentType: type } });
  return json({ url: `/files/${key}` });
};

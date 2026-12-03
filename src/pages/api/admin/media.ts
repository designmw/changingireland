export const prerender = false;

import type { APIRoute } from 'astro';
import { isEditor } from '~/lib/admin';
import { getDb, getUploads } from '~/lib/auth';

const PAGE_SIZE = 24;

interface MediaItem {
  url: string;
  /** Article title or file name, shown under the thumbnail. */
  label: string;
  alt: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

const fileName = (url: string) => url.split('/').pop() ?? url;

/**
 * The media library behind the featured image picker: everything uploaded
 * through the admin (newest first), then every featured image already used on
 * an article, which is how the imported WordPress archive is reached.
 */
export const GET: APIRoute = async (context) => {
  if (!(await isEditor(context))) return json({ error: 'Not allowed' }, 403);
  const db = await getDb();
  const uploads = await getUploads();
  if (!db || !uploads) return json({ error: 'Media library unavailable' }, 503);

  const objects: R2Object[] = [];
  let cursor: string | undefined;
  do {
    const listed = await uploads.list({ prefix: 'uploads/editor/', cursor });
    objects.push(...listed.objects);
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  const { results } = await db
    .prepare(
      `SELECT title, image_url, image_alt FROM posts WHERE image_url != ''
        ORDER BY COALESCE(published_at, created_at) DESC`
    )
    .all<{ title: string; image_url: string; image_alt: string }>();

  const used = new Map<string, MediaItem>();
  for (const r of results ?? []) {
    if (!used.has(r.image_url)) used.set(r.image_url, { url: r.image_url, label: r.title, alt: r.image_alt });
  }

  const items = new Map<string, MediaItem>();
  objects
    // Skip the generated siblings: name.jpg.w320.webp and name.jpg.webp.
    .filter((o) => !/\.w\d+\.webp$|\.(png|jpe?g|gif|webp)\.webp$/i.test(o.key))
    .sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime())
    .forEach((o) => {
      const url = `/files/${o.key}`;
      // Drop the upload timestamp from the displayed name.
      items.set(url, used.get(url) ?? { url, label: fileName(url).replace(/^\d{10,}-/, ''), alt: '' });
    });
  for (const [url, item] of used) if (!items.has(url)) items.set(url, item);

  const q = (context.url.searchParams.get('q') ?? '').trim().toLowerCase();
  const all = [...items.values()].filter(
    (i) => !q || `${i.label} ${i.alt} ${fileName(i.url)}`.toLowerCase().includes(q)
  );
  const offset = Math.max(0, Number(context.url.searchParams.get('offset')) || 0);
  return json({ items: all.slice(offset, offset + PAGE_SIZE), more: offset + PAGE_SIZE < all.length });
};

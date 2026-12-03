/**
 * Browser side of /api/admin/upload, shared by the rich-text editor and the
 * featured image picker.
 */
import { toResponsiveWebp } from '~/lib/webp-client';

/** Upload an image and resolve with its URL. Throws an Error worth showing. */
export async function uploadImage(file: File): Promise<string> {
  const body = new FormData();
  // Compress client-side and include the real responsive candidates used by
  // article cards. Workers cannot run an image encoder after upload.
  const upload = await toResponsiveWebp(file);
  body.append('image', upload.primary);
  upload.variants.forEach(({ width, file: variant }) => body.append(`image_${width}`, variant));
  let res: Response;
  let json: { url?: string; error?: string };
  try {
    res = await fetch('/api/admin/upload', { method: 'POST', body });
    json = (await res.json()) as { url?: string; error?: string };
  } catch {
    throw new Error('Upload failed. Check your connection and try again.');
  }
  if (!res.ok || !json.url) throw new Error(json.error ?? 'Upload failed. Try a smaller image.');
  return json.url;
}

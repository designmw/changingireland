/** Video upload rules, shared by the editor and /api/admin/upload-video. */
export const VIDEO_TYPES: Record<string, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm' };
/** Cloudflare refuses request bodies over 100 MB, so stay safely under it. */
export const MAX_VIDEO_BYTES = 90 * 1024 * 1024;
export const VIDEO_RULES = 'MP4 or WebM, up to 90 MB';

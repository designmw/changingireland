import { describe, expect, it } from 'vitest';
import { isRasterImage } from '~/lib/image-type';

const file = (...parts: Array<string | number[]>) =>
  new Blob(parts.map((p) => (typeof p === 'string' ? p : new Uint8Array(p))));

describe('uploaded image check', () => {
  it.each([
    ['PNG', file([0x89], 'PNG\r\n', [0x1a], '\nrest')],
    ['JPEG', file([0xff, 0xd8, 0xff, 0xe0], 'rest')],
    ['GIF', file('GIF89a rest')],
    ['WebP', file('RIFF', [1, 2, 3, 4], 'WEBPVP8 ')],
  ])('accepts a %s', async (_name, blob) => {
    expect(await isRasterImage(blob)).toBe(true);
  });
  it.each(['<svg xmlns="http://www.w3.org/2000/svg">', '<!doctype html>', ''])('rejects %j', async (content) => {
    expect(await isRasterImage(file(content))).toBe(false);
  });
});

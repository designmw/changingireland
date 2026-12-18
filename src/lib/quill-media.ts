/**
 * Quill formats for the media it can't hold natively: captioned <figure>s,
 * uploaded <video> files, and <iframe> embeds. Without these, opening an
 * article in the visual editor flattens captions into body text, drops video,
 * and turns YouTube embeds into plain links.
 *
 * Each is a single block embed that keeps its own markup. The server sanitiser
 * (src/lib/sanitize.ts) still decides what is actually saved.
 */
import Quill from 'quill';

export interface MediaValue {
  attrs: Record<string, string>;
  html: string;
}

/** Remove anything executable before markup is placed in the live editor. */
function scrub(root: Element) {
  root.querySelectorAll('script, style').forEach((el) => el.remove());
  [root, ...root.querySelectorAll('*')].forEach((el) => {
    [...el.attributes].forEach((a) => {
      if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
    });
  });
}

export function mediaValue(node: Element): MediaValue {
  const attrs: Record<string, string> = {};
  [...node.attributes].forEach((a) => {
    if (a.name !== 'contenteditable') attrs[a.name] = a.value;
  });
  return { attrs, html: node.innerHTML };
}

const BlockEmbed = Quill.import('blots/block/embed') as unknown as {
  new (...args: unknown[]): { domNode: Element };
  create(value?: unknown): Element;
};

function define(blotName: string, tagName: string) {
  class MediaBlot extends BlockEmbed {
    static blotName = blotName;
    static tagName = tagName;
    static create(value: MediaValue) {
      const node = super.create();
      Object.entries(value.attrs).forEach(([name, v]) => node.setAttribute(name, v));
      node.innerHTML = value.html;
      scrub(node);
      node.setAttribute('contenteditable', 'false');
      return node;
    }
    static value(node: Element) {
      return mediaValue(node);
    }
    /** Quill's own video format would otherwise be saved as a link. */
    html() {
      const copy = this.domNode.cloneNode(true) as Element;
      copy.removeAttribute('contenteditable');
      return copy.outerHTML;
    }
  }
  Quill.register(`formats/${blotName}`, MediaBlot as never, true);
}

define('figure', 'FIGURE');
define('videofile', 'VIDEO');
define('video', 'IFRAME');

/** Turn a YouTube or Vimeo page address into its embed address. */
export function embedUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.)/, '');
  const parts = url.pathname.split('/').filter(Boolean);
  let id: string | null | undefined;
  if (host === 'youtu.be') id = parts[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = ['embed', 'shorts', 'live'].includes(parts[0]) ? parts[1] : url.searchParams.get('v');
  } else if (host === 'vimeo.com' && /^\d+$/.test(parts[0] ?? '')) {
    return `https://player.vimeo.com/video/${parts[0]}`;
  }
  return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
}

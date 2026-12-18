/**
 * Server-side HTML sanitiser for article bodies (and magazine descriptions).
 *
 * The admin editor is Quill, but Quill only runs in the browser: the body
 * arrives as a plain form field, so anyone with an editor login can POST
 * arbitrary HTML straight to /admin/news/edit and skip the editor entirely.
 * That HTML is rendered with `set:html` on public pages, which makes it
 * same-origin script — enough for an editor-level account to drive an admin's
 * browser through /admin/users. Everything saved from the admin goes through
 * here first.
 *
 * Engine: sanitize-html (htmlparser2). It replaced ultrahtml after a security
 * audit found ultrahtml's serialiser (a) wrote attribute values back without
 * escaping `"`, so `alt='" onerror="…'` broke out into a live handler, (b)
 * kept comments and `<![CDATA[`/`<!x>` constructs that browsers re-parse into
 * real tags, and (c) left entity-encoded schemes (`javascript&colon;`) for the
 * browser to decode. sanitize-html escapes every attribute value on output,
 * drops comments/CDATA, and decodes entities + strips control characters
 * before its scheme check. The allowlists below are unchanged.
 *
 * Runs on save, not on read: the ~1k articles imported from WordPress keep the
 * HTML they already have. Editing an old article re-sanitises it, so inline
 * `style` on an imported article is lost the first time it is saved. That is
 * the intended trade — imported markup is trusted, re-submitted markup is not.
 */
import sanitizeHtml from 'sanitize-html';

/** Tags an article body may contain. Anything else is unwrapped or dropped. */
const ALLOW_ELEMENTS = [
  'p',
  'br',
  'hr',
  'div',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'sub',
  'sup',
  'mark',
  'small',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'blockquote',
  'pre',
  'code',
  'a',
  'img',
  'figure',
  'figcaption',
  'picture',
  'source',
  'video',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'iframe',
];

/**
 * Tags removed *with their children* rather than unwrapped. Without this,
 * `<script>alert(1)</script>` would drop the tag but keep `alert(1)` as
 * visible text — harmless, but it would litter the article.
 */
const DROP_ELEMENTS = [
  'script',
  'style',
  'noscript',
  'template',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'link',
  'meta',
  'base',
];

/**
 * Attribute name → tags it survives on. Deliberately absent: `style` (inline
 * positioning is a clickjacking surface), every `on*` handler, and `srcset`
 * (a second URL list that would need its own parser).
 */
const ALLOW_ATTRIBUTES: Record<string, string[]> = {
  href: ['a'],
  src: ['img', 'iframe', 'source', 'video'],
  alt: ['img'],
  title: ['a', 'img', 'iframe', 'abbr'],
  width: ['img', 'iframe', 'video', 'table', 'td', 'th'],
  height: ['img', 'iframe', 'video'],
  loading: ['img', 'iframe'],
  decoding: ['img'],
  target: ['a'],
  rel: ['a'],
  class: ALLOW_ELEMENTS,
  id: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'section', 'a', 'p'],
  colspan: ['td', 'th'],
  rowspan: ['td', 'th'],
  scope: ['td', 'th'],
  span: ['col', 'colgroup'],
  type: ['ol', 'source'],
  controls: ['video'],
  preload: ['video'],
  playsinline: ['video'],
  poster: ['video'],
  start: ['ol'],
  reversed: ['ol'],
  datetime: ['time'],
  cite: ['blockquote'],
  allow: ['iframe'],
  allowfullscreen: ['iframe'],
  frameborder: ['iframe'],
  media: ['source'],
};

/** URL schemes an author may link to (applies to href, src, cite). */
const SAFE_SCHEMES = ['http', 'https', 'mailto', 'tel'];

/**
 * Hosts allowed in an `<iframe src>`. An iframe pointing anywhere else is
 * dropped: article embeds in practice mean video and maps, and an unrestricted
 * iframe is a phishing surface on our own origin.
 */
const IFRAME_HOSTS = [
  'www.youtube.com',
  'youtube.com',
  'www.youtube-nocookie.com',
  'youtube-nocookie.com',
  'player.vimeo.com',
  'open.spotify.com',
  'w.soundcloud.com',
  'maps.google.com',
  'www.google.com',
];

/** True if an `<iframe src>` is https on one of the embed hosts above. */
function isAllowedIframe(value: string | undefined): boolean {
  if (!value) return false;
  try {
    // Protocol-relative embeds ("//www.youtube.com/…") are still common in
    // imported WordPress markup, so give the parser a base to resolve against.
    const url = new URL(value, 'https://changingireland.ie');
    return url.protocol === 'https:' && IFRAME_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

/** ALLOW_ATTRIBUTES is keyed by attribute; sanitize-html wants it by tag. */
const ATTRIBUTES_BY_TAG: Record<string, string[]> = {};
for (const [attr, tags] of Object.entries(ALLOW_ATTRIBUTES)) {
  for (const tag of tags) (ATTRIBUTES_BY_TAG[tag] ??= []).push(attr);
}

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ALLOW_ELEMENTS,
  allowedAttributes: ATTRIBUTES_BY_TAG,
  // Removed with their contents (everything else not allowed is unwrapped).
  nonTextTags: DROP_ELEMENTS,
  disallowedTagsMode: 'discard',
  allowedSchemes: SAFE_SCHEMES,
  allowedSchemesAppliedToAttributes: ['href', 'src', 'cite', 'poster'],
  allowProtocolRelative: true, // "//host/x" resolves to https here; iframes are host-checked below
  // An iframe that isn't an approved https embed is dropped entirely.
  exclusiveFilter: (frame) => frame.tag === 'iframe' && !isAllowedIframe(frame.attribs.src),
  transformTags: {
    // The page already has its own <h1> (the headline); demote body ones.
    h1: 'h2',
    // Anything opening a new tab must not hand the opener a window reference.
    a: (tagName, attribs) => {
      if (attribs.target === '_blank') {
        const rel = attribs.rel ?? '';
        const tokens = new Set(rel.toLowerCase().split(/\s+/).filter(Boolean));
        tokens.delete('opener');
        tokens.add('noopener');
        tokens.add('noreferrer');
        attribs.rel = [...tokens].join(' ');
      }
      return { tagName, attribs };
    },
  },
};

/**
 * Sanitise an article body. Returns HTML safe to render with `set:html`.
 * Empty input short-circuits so a blank article doesn't cost a parse.
 */
export function sanitizeArticleHtml(html: string): string {
  if (!html.trim()) return '';
  return sanitizeHtml(html, OPTIONS);
}

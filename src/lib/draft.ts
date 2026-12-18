/**
 * Keeps an unsaved copy of the article form in this browser, so a sign-out, a
 * closed tab or a failed save never loses the editor's work. The copy is
 * offered back when the article is next opened, and removed once a save is
 * confirmed (/admin/news?saved=1).
 */
export type Draft = { at: number; values: Record<string, string | boolean> };

const PREFIX = 'ci-draft:';
const SUBMITTED = 'ci-draft-submitted';
const MAX_AGE = 7 * 86_400_000;
const FIELDS = [
  'title',
  'content',
  'excerpt',
  'categories',
  'tags',
  'author',
  'slug',
  'image_url',
  'image_alt',
  'published_at',
  'published',
  'featured',
];

type Field = HTMLInputElement | HTMLTextAreaElement;
const field = (form: HTMLFormElement, name: string) => form.querySelector<Field>(`[name="${name}"]`);
const isBox = (el: Field): el is HTMLInputElement => el.type === 'checkbox';

export function readForm(form: HTMLFormElement): Draft['values'] {
  const values: Draft['values'] = {};
  for (const name of FIELDS) {
    const el = field(form, name);
    if (el) values[name] = isBox(el) ? el.checked : el.value;
  }
  return values;
}

export function writeForm(form: HTMLFormElement, values: Draft['values']) {
  for (const [name, value] of Object.entries(values)) {
    const el = field(form, name);
    if (!el) continue;
    if (isBox(el)) el.checked = value === true;
    else el.value = String(value);
    el.dispatchEvent(new Event(name === 'content' ? 'ci:content-replaced' : 'input'));
  }
}

const same = (a: Draft['values'], b: Draft['values']) => JSON.stringify(a) === JSON.stringify(b);

export function initDraft(form: HTMLFormElement, id: string, banner: HTMLElement) {
  const key = PREFIX + id;
  const opened = readForm(form);
  let last = opened;
  let waiting: Draft | null = null;

  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Draft | null;
    if (stored && Date.now() - stored.at < MAX_AGE && !same(stored.values, opened)) waiting = stored;
  } catch {
    /* unreadable or storage blocked: nothing to offer */
  }

  const save = () => {
    // While an older copy is on offer it must not be overwritten.
    if (waiting || !form.isConnected) return;
    const values = readForm(form);
    if (same(values, last)) return;
    last = values;
    try {
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), values } satisfies Draft));
    } catch {
      /* storage full or blocked */
    }
  };

  if (waiting) {
    banner.querySelector('[data-draft-time]')!.textContent = new Date(waiting.at).toLocaleString('en-IE', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    banner.hidden = false;
    banner.querySelector('[data-draft-restore]')!.addEventListener('click', () => {
      writeForm(form, waiting!.values);
      waiting = null;
      banner.hidden = true;
    });
    banner.querySelector('[data-draft-discard]')!.addEventListener('click', () => {
      try {
        localStorage.removeItem(key);
      } catch {
        /* storage blocked */
      }
      waiting = null;
      banner.hidden = true;
    });
  }

  const timer = setInterval(() => (form.isConnected ? save() : clearInterval(timer)), 2000);
  window.addEventListener('pagehide', save);
  form.addEventListener('submit', () => {
    save();
    try {
      sessionStorage.setItem(SUBMITTED, key);
    } catch {
      /* storage blocked */
    }
  });
}

/** Call once a save has been confirmed by the server. */
export function clearSavedDraft() {
  try {
    const key = sessionStorage.getItem(SUBMITTED);
    if (key) localStorage.removeItem(key);
    sessionStorage.removeItem(SUBMITTED);
  } catch {
    /* storage blocked */
  }
}

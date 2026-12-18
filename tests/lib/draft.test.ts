// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearSavedDraft, initDraft } from '~/lib/draft';

function page(title = 'Old title') {
  document.body.innerHTML = `
    <div id="b" hidden><span data-draft-time></span>
      <button data-draft-restore></button><button data-draft-discard></button></div>
    <form><input name="title" value="${title}"><textarea name="content">Body</textarea>
      <input type="checkbox" name="published"></form>`;
  const form = document.querySelector('form')!;
  const banner = document.getElementById('b')!;
  initDraft(form, '7', banner);
  return { form, banner, title: form.querySelector<HTMLInputElement>('[name="title"]')! };
}

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useRealTimers();
});

describe('article draft', () => {
  it('offers typed but unsaved work back, and restores it', () => {
    vi.useFakeTimers();
    page().title.value = 'New title';
    vi.advanceTimersByTime(2500);

    const again = page();
    expect(again.banner.hidden).toBe(false);
    vi.advanceTimersByTime(2500); // must not overwrite the copy on offer
    again.banner.querySelector<HTMLButtonElement>('[data-draft-restore]')!.click();
    expect(again.title.value).toBe('New title');
    expect(again.banner.hidden).toBe(true);
  });
  it('is removed once the save is confirmed', () => {
    const first = page();
    first.title.value = 'Saved title';
    first.form.dispatchEvent(new Event('submit'));
    expect(localStorage.getItem('ci-draft:7')).not.toBeNull();
    clearSavedDraft();
    expect(localStorage.getItem('ci-draft:7')).toBeNull();
    expect(page().banner.hidden).toBe(true);
  });
});

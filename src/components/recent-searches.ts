import {
  createSearchHistory,
  type SearchHistoryOptions,
} from '../search-history';
import './recent-searches.css';

export function mountRecentSearches(
  root: HTMLElement,
  search: HTMLInputElement,
  options: SearchHistoryOptions,
  signal: AbortSignal,
) {
  const panel = root.querySelector<HTMLElement>('#recent-searches')!;
  const list = panel.querySelector('ul')!;
  const template = panel.querySelector('template')!;
  const clear = panel.querySelector('button')!;
  const empty = panel.querySelector('span')!;
  const history = createSearchHistory(options);
  const { storage } = options;
  let pending: string | undefined;

  function row(query: string) {
    const item = template.content.cloneNode(true) as DocumentFragment;
    item.querySelector('span')!.textContent = query;
    item
      .querySelector('.recent-remove')!
      .setAttribute('aria-label', `删除搜索记录 ${query}`);
    for (const button of item.querySelectorAll('button')) button.value = query;
    return item;
  }

  function open() {
    if (search.value.trim()) return;
    const entries = history.list();
    clear.hidden = entries.length === 0;
    empty.hidden = !clear.hidden;
    list.replaceChildren(...entries.map(row));
    panel.hidden = false;
  }

  function close() {
    panel.hidden = true;
  }

  function dismissOutside(event: Event) {
    if (!root.contains(event.target as Node)) close();
  }

  function commit() {
    history.add(search.value.trim() || pending || '');
    pending = undefined;
  }

  function savePending() {
    if (pending !== undefined) commit();
  }

  function onInput(event: Event) {
    const input = event as InputEvent;
    close();
    if (input.isComposing) return;
    if (!search.value.trim()) {
      savePending();
      open();
      return;
    }
    // Backspacing to an empty field should recall the query, not its first letter.
    if (input.inputType?.startsWith('delete')) pending ??= '';
    else pending = search.value;
  }

  function select(event: MouseEvent) {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    if (button.classList.contains('recent-query')) {
      search.value = button.value;
      search.dispatchEvent(new Event('input', { bubbles: true }));
      commit();
      search.focus();
      return;
    }
    const index = Array.from(list.querySelectorAll('.recent-remove')).indexOf(
      button,
    );
    if (button === clear) history.clear();
    else history.remove(button.value);
    open();
    const remaining =
      list.querySelectorAll<HTMLButtonElement>('.recent-remove');
    (remaining[index] ?? remaining[index - 1] ?? search).focus();
  }

  function onKey(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Escape' && !panel.hidden) {
      event.preventDefault();
      search.focus();
      close();
      return;
    }
    if (event.key === 'Enter' && event.target === search) {
      commit();
      close();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (search.value.trim()) return;
    event.preventDefault();
    if (panel.hidden) open();
    const targets = [
      search,
      ...list.querySelectorAll<HTMLButtonElement>('.recent-query'),
    ];
    const current = Math.max(
      0,
      targets.indexOf(event.target as HTMLButtonElement),
    );
    const step = event.key === 'ArrowDown' ? 1 : -1;
    targets[(current + step + targets.length) % targets.length].focus();
  }

  search.addEventListener('focus', open, { signal });
  search.addEventListener('click', open, { signal });
  search.addEventListener('input', onInput, { signal });
  search.addEventListener('compositionend', onInput, { signal });
  search.addEventListener('blur', savePending, { signal });
  root.addEventListener('keydown', onKey, { signal });
  panel.addEventListener('click', select, { signal });
  document.addEventListener('pointerdown', dismissOutside, { signal });
  document.addEventListener('focusin', dismissOutside, { signal });
  if (storage) {
    window.addEventListener(
      'storage',
      (event) => {
        if (!panel.hidden && (event.key === storage.key || event.key === null))
          open();
      },
      { signal },
    );
    window.addEventListener('pagehide', savePending, { signal });
    signal.addEventListener('abort', savePending, { once: true });
  } else signal.addEventListener('abort', clearHistory, { once: true });

  function clearHistory() {
    pending = undefined;
    search.value = '';
    history.clear();
    list.replaceChildren();
    close();
  }
  return clearHistory;
}

import './catalog-search.css';
import template from './catalog-search.html?raw';
import { mountRecentSearches } from './recent-searches';
import type { SearchHistoryOptions } from '../search-history';

interface CatalogSearchOptions extends SearchHistoryOptions {
  id: string;
  label: string;
  placeholder: string;
  signal: AbortSignal;
}

function mountSearchShortcut(
  root: HTMLElement,
  search: HTMLInputElement,
  signal: AbortSignal,
) {
  root.querySelector('kbd')!.textContent = /Mac|iPhone|iPad/.test(
    navigator.platform,
  )
    ? '⌘ K'
    : 'Ctrl K';
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey
      )
        return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k')
        return;
      if (!search.getClientRects().length) return;
      event.preventDefault();
      search.focus({ preventScroll: true });
      search.scrollIntoView({ block: 'nearest' });
      search.select();
    },
    { signal },
  );
}

export function mountCatalogSearch(
  root: HTMLElement,
  options: CatalogSearchOptions,
) {
  root.innerHTML = template;
  const input = root.querySelector('input')!;
  input.id = options.id;
  input.setAttribute('aria-label', options.label);
  input.placeholder = options.placeholder;
  mountSearchShortcut(root, input, options.signal);
  const clearHistory = mountRecentSearches(
    root,
    input,
    options,
    options.signal,
  );
  return { input, clearHistory };
}

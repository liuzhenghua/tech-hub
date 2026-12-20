import { mountCategoryMenu } from './components/catalog-categories';
import { catalogIcon } from './components/catalog-icon';
import { mountViewSwitcher } from './components/catalog-views';
import { readRecentTools, recentToolsKey } from './tool-usage';
import { mountCatalogSearch } from './components/catalog-search';
import { normalizeSearch } from './search-history';

const categories = [
  ['', '全部'],
  ['text', '文本与数据'],
  ['security', '编码与安全'],
  ['media', '图片与 PDF'],
  ['time', '时间与日期'],
] as const;

/** Filter the tool directory locally without navigating or accessing documents. */
export function mountToolCatalog(root: HTMLElement): () => void {
  const empty = root.querySelector<HTMLElement>('#tool-empty')!;
  const filters = root.querySelector<HTMLElement>('#tool-categories')!;
  const results = root.querySelector<HTMLElement>('#tool-results')!;
  const grid = root.querySelector<HTMLElement>('.tools-grid')!;
  const meta = root.querySelector<HTMLTemplateElement>('#tool-meta')!;
  const events = new AbortController();
  const { signal } = events;
  let storage: Storage | null = null;
  try {
    storage = localStorage;
  } catch {
    // Some browsers block access to localStorage itself.
  }
  const { input: search } = mountCatalogSearch(
    root.querySelector('.catalog-search')!,
    {
      id: 'tool-search',
      label: '搜索工具',
      placeholder: '搜索工具、用途或算法…',
      storage: storage ? { store: storage, key: 'tool-search-history' } : null,
      signal,
    },
  );
  const { categoryName, categoryCount, focusCategory } = mountCategoryMenu(
    filters,
    signal,
  );
  let category = '';
  const cards = Array.from(
    grid.querySelectorAll<HTMLElement>('.tool'),
    (card) => {
      const text = normalizeSearch(
        `${card.textContent} ${card.dataset.keywords || ''}`,
      );
      card.append(meta.content.cloneNode(true));
      return { card, text };
    },
  );
  const buttons = categories.map(([value, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    const count = document.createElement('span');
    count.className = 'category-count';
    count.textContent = String(
      cards.filter(({ card }) => !value || card.dataset.category === value)
        .length,
    );
    button.append(catalogIcon(value || 'tools'), label, count);
    button.addEventListener(
      'click',
      () => {
        category = value;
        filter();
      },
      { signal },
    );
    filters.append(button);
    return { button, value, label };
  });

  function sortByRecency() {
    const recent = readRecentTools();
    const order = new Map<string, number>(recent.map((id, i) => [id, i]));
    const rank = (card: HTMLElement) =>
      order.get(card.dataset.toolId!) ?? recent.length;
    // Always start from the original markup order for tools without history.
    const sorted = [...cards].sort((a, b) => rank(a.card) - rank(b.card));
    sorted.forEach(({ card }, index) => {
      const next = grid.children[index];
      if (next === card) return;
      if (grid.moveBefore) grid.moveBefore(card, next);
      else grid.insertBefore(card, next);
    });
  }

  function filter() {
    const terms = normalizeSearch(search.value)
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    let count = 0;
    for (const { card, text } of cards) {
      card.hidden =
        (Boolean(category) && card.dataset.category !== category) ||
        !terms.every((term) => text.includes(term));
      if (!card.hidden) count++;
    }
    empty.hidden = count > 0;
    for (const { button, value, label } of buttons) {
      const active = value === category;
      button.setAttribute('aria-pressed', String(active));
      if (active) categoryName.textContent = value ? label : '全部工具';
    }
    categoryCount.textContent = terms.length
      ? `匹配 ${count} 个`
      : String(count);
    results.textContent =
      category || terms.length
        ? `显示 ${count} / ${cards.length} 个工具`
        : `共 ${cards.length} 个工具`;
  }

  mountViewSwitcher(
    root.querySelector('.catalog-views')!,
    grid,
    'tool-catalog-view',
    signal,
  );
  window.addEventListener(
    'storage',
    (event) => {
      if (event.key === null || event.key === recentToolsKey) sortByRecency();
    },
    { signal },
  );
  window.addEventListener('pageshow', sortByRecency, { signal });
  window.addEventListener('focus', sortByRecency, { signal });
  search.addEventListener('input', filter, { signal });
  empty.querySelector('button')!.addEventListener(
    'click',
    () => {
      category = '';
      search.value = '';
      filter();
      focusCategory();
    },
    { signal },
  );
  sortByRecency();
  filter();
  return () => events.abort();
}

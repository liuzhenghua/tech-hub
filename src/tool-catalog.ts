import { mountViewSwitcher } from './components/catalog-views';
import { readUsage, type ToolId } from './tool-usage';
import { mountCatalogSearch } from './components/catalog-search';
import { normalizeSearch } from './search-history';

const categories = [
  ['', '全部'],
  ['text', '文本与数据'],
  ['security', '编码与安全'],
  ['media', '图片与 PDF'],
  ['time', '时间与日期'],
];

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
  let category = '';
  const cards = Array.from(
    grid.querySelectorAll<HTMLElement>('.tool'),
    (card) => {
      const text = normalizeSearch(
        `${card.textContent} ${card.dataset.keywords || ''}`,
      );
      card.append(meta.content.cloneNode(true));
      const usage = card.querySelector<HTMLElement>('.tool-usage')!;
      return { card, text, usage };
    },
  );
  const buttons = categories.map(([value, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    const count = document.createElement('span');
    count.textContent = String(
      cards.filter(({ card }) => !value || card.dataset.category === value)
        .length,
    );
    button.append(label, count);
    button.addEventListener(
      'click',
      () => {
        category = value;
        filter();
      },
      { signal },
    );
    filters.append(button);
    return { button, value };
  });

  function updateUsage() {
    const counts = readUsage();
    const count = (card: HTMLElement) =>
      counts[card.dataset.toolId as ToolId] || 0;
    const sorted = [...cards].sort((a, b) => count(b.card) - count(a.card));
    sorted.forEach(({ card, usage }, index) => {
      const value = count(card);
      usage.hidden = !value;
      usage.querySelector('span')!.textContent = String(value);
      usage.title = `使用 ${value} 次`;
      usage.setAttribute('aria-label', usage.title);
      if (grid.children[index] !== card)
        grid.insertBefore(card, grid.children[index]);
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
    for (const item of buttons)
      item.button.setAttribute('aria-pressed', String(item.value === category));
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
  window.addEventListener('storage', updateUsage, { signal });
  window.addEventListener('pageshow', updateUsage, { signal });
  window.addEventListener('focus', updateUsage, { signal });
  search.addEventListener('input', filter, { signal });
  empty.querySelector('button')!.addEventListener(
    'click',
    () => {
      category = '';
      search.value = '';
      filter();
      search.focus();
    },
    { signal },
  );
  updateUsage();
  filter();
  return () => events.abort();
}

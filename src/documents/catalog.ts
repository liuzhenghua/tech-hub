import { catalogIcon } from '../components/catalog-icon';
import { documentCard } from './catalog-card';
import type { DocumentSession } from './session';
import type { DocumentGroup } from './groups';
import { matchingGroupDocuments } from './groups';
import { categoryOf } from './preview';
import { documentFolders, folderLabel } from './folders';
import { documentLoading } from '../components/document-loading';
import { compareModificationTimes } from './modification-times';

export interface CatalogElements {
  categories: HTMLElement;
  categoryName: HTMLElement;
  categoryCount: HTMLElement;
  focusCategory: () => void;
  order: HTMLElement;
  search: HTMLInputElement;
  files: HTMLElement;
  total: HTMLElement;
}
export function createCatalog(
  elements: CatalogElements,
  session: DocumentSession,
  open: (path: string) => void,
) {
  let category = '',
    disposed = false,
    generation = 0,
    indexing = false;
  let failures: string[] = [];
  const events = new AbortController();
  const directory = session.config.docsDir ?? 'docs';
  function categoryLabel(value: string) {
    if (!value) return '全部文档';
    if (value === '@root') return '根目录';
    return folderLabel(
      value.slice(directory ? directory.length + 1 : 0),
      session.folders,
    );
  }

  function renderCategories(groups: DocumentGroup[]) {
    const counts = new Map([['', groups.length]]);
    for (const { entry } of groups) {
      const value = categoryOf(entry.path, directory);
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    if (!counts.has(category)) category = '';
    elements.categories.replaceChildren();
    for (const [value, count] of counts) {
      const button = document.createElement('button');
      button.type = 'button';
      button.value = value;
      const label = document.createElement('span');
      label.textContent = categoryLabel(value);
      const total = document.createElement('span');
      total.className = 'category-count';
      total.textContent = String(count);
      button.append(catalogIcon(value ? 'folder' : 'library'), label, total);
      button.onclick = () => {
        category = value;
        filter();
      };
      elements.categories.append(button);
    }
  }

  function renderEmpty(filtered: boolean) {
    const empty = document.createElement('div');
    empty.className = 'document-empty';
    const message = document.createElement('p');
    message.textContent = filtered
      ? '没有匹配的文档。'
      : '暂无可显示的主文档。';
    empty.append(message);
    if (filtered) {
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = '清除筛选';
      reset.onclick = () => {
        category = '';
        elements.search.value = '';
        filter();
        elements.focusCategory();
      };
      empty.append(reset);
    }
    elements.files.append(empty);
  }
  function renderFailures() {
    if (!failures.length) return;
    const notice = document.createElement('div');
    notice.className = 'document-index-notice';
    const summary = document.createElement('div');
    summary.className = 'document-index-summary';
    const message = document.createElement('span');
    message.textContent = `${failures.length} 篇文档暂未更新，搜索结果和子文档归属可能不完整。`;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = '重试';
    retry.onclick = () => void index();
    summary.append(message, retry);
    const details = document.createElement('details');
    const label = document.createElement('summary');
    label.textContent = '查看详情';
    const list = document.createElement('ul');
    for (const path of failures) {
      const item = document.createElement('li');
      item.textContent = path;
      list.append(item);
    }
    details.append(label, list);
    notice.append(summary, details);
    elements.files.prepend(notice);
  }

  function mainDocuments() {
    return session
      .groups()
      .filter((group) => session.preview(group.entry.path));
  }

  function render() {
    if (disposed) return;
    const groups = mainDocuments();
    renderCategories(groups);
    renderResults(groups);
  }

  function filter() {
    if (!disposed) renderResults(mainDocuments());
  }

  function activityTime(group: DocumentGroup) {
    return Math.max(
      Number.isFinite(group.entry.modifiedAt) ? group.entry.modifiedAt! : 0,
      session.lastReadAt(group.entry.path),
      ...group.children.map((child) => session.lastReadAt(child.path)),
    );
  }

  function matchingCards(groups: DocumentGroup[], query: string) {
    const preview = (path: string) => session.preview(path);
    const items = groups.flatMap((group) => {
      const path = group.entry.path;
      if (category && categoryOf(path, directory) !== category) return [];
      if (!query)
        return [{ group, visibleChildren: group.children, titleMatch: false }];
      const matches = matchingGroupDocuments(group, preview, query);
      if (
        !matches.length &&
        !documentFolders(path, directory, session.folders).some((name) =>
          name.toLowerCase().includes(query),
        )
      )
        return [];
      const titleMatch = matches.some((entry) =>
        preview(entry.path)?.title?.toLowerCase().includes(query),
      );
      const visibleChildren = matches.filter((entry) => entry.path !== path);
      return [{ group, visibleChildren, titleMatch }];
    });
    return items.sort(
      (a, b) =>
        Number(b.titleMatch) - Number(a.titleMatch) ||
        activityTime(b.group) - activityTime(a.group) ||
        compareModificationTimes(a.group.entry, b.group.entry),
    );
  }
  function renderSummary(
    groups: DocumentGroup[],
    count: number,
    query: string,
  ) {
    elements.categoryCount.textContent = query
      ? `匹配 ${count} 篇`
      : String(count);
    const summary = document.createElement('span');
    summary.textContent =
      category || query
        ? `${count} / ${groups.length} 篇主文档`
        : `共 ${groups.length} 篇主文档`;
    elements.total.replaceChildren();
    elements.total.append(summary);
    if (
      indexing ||
      groups.some((group) => !Number.isFinite(group.entry.modifiedAt))
    ) {
      const status = document.createElement('small');
      status.textContent = indexing
        ? '索引更新中 · 正在更新排序时间'
        : '部分修改时间未获取';
      elements.total.append(status);
    }
  }

  function renderResults(groups: DocumentGroup[]) {
    elements.files.replaceChildren();
    elements.files.setAttribute('aria-busy', String(indexing));
    elements.categoryName.textContent = categoryLabel(category);
    for (const button of elements.categories.children)
      button.setAttribute(
        'aria-pressed',
        String((button as HTMLButtonElement).value === category),
      );
    const query = elements.search.value.trim().toLowerCase();
    const items = matchingCards(groups, query);
    elements.order.textContent = query ? '标题匹配优先' : '最近阅读与更新';
    renderSummary(groups, items.length, query);
    for (const { group, visibleChildren } of items)
      elements.files.append(
        documentCard(
          group.entry,
          visibleChildren,
          Boolean(query),
          session,
          open,
        ),
      );
    if (!items.length && indexing)
      elements.files.append(documentLoading('catalog'));
    else if (!items.length) renderEmpty(Boolean(category || query));
    renderFailures();
  }
  async function index() {
    const id = ++generation;
    failures = [];
    if (!session.source) {
      indexing = false;
      render();
      return;
    }
    indexing = true;
    render();
    try {
      const missing = await session.buildIndex();
      if (disposed || id !== generation) return;
      failures = missing;
    } catch (error) {
      if (disposed || id !== generation) return;
      failures =
        error instanceof Error && error.name === 'AbortError'
          ? []
          : session.entries.map((entry) => entry.path);
    }
    if (disposed || id !== generation) return;
    indexing = false;
    render();
  }
  elements.search.addEventListener('input', filter, { signal: events.signal });
  return {
    render,
    reset() {
      category = '';
      void index();
    },
    dispose() {
      disposed = true;
      generation++;
      events.abort();
    },
  };
}

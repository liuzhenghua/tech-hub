import { config } from '../config';
import { parseRoute, documentHash } from '../routes';
import { isDocumentPath } from '../document-paths';
import { createCatalog } from '../documents/catalog';
import { createReader } from '../documents/reader';
import { mountDocumentExport } from '../documents/export';
import { mountBundleExport } from '../documents/bundle-export';
import { createToast } from '../toast';
import { setPageMetadata } from '../page-metadata';

import template from './documents-page.html?raw';
import { mountCatalogSearch } from '../components/catalog-search';
import { mountViewSwitcher } from '../components/catalog-views';
import './unlock.css';
import './document-catalog.css';
import './document-reader.css';
import type { PageServices } from './types';

function mountCategoryMenu(layout: HTMLElement, signal: AbortSignal) {
  const toggle = layout.querySelector<HTMLButtonElement>('#category-toggle')!;
  const sidebar = layout.querySelector<HTMLElement>('.library-sidebar')!;
  const options = layout.querySelector('#categories')!;
  const expanded = () => toggle.getAttribute('aria-expanded') === 'true';
  function close() {
    toggle.setAttribute('aria-expanded', 'false');
  }
  function dismiss(event: Event) {
    if (expanded() && !sidebar.contains(event.target as Node)) close();
  }
  toggle.addEventListener(
    'click',
    () => {
      toggle.setAttribute('aria-expanded', String(!expanded()));
    },
    { signal },
  );
  options.addEventListener(
    'click',
    (event) => {
      if (!(event.target as Element).closest('button')) return;
      if (expanded()) {
        close();
        toggle.focus({ preventScroll: true });
      }
      const offset = parseFloat(getComputedStyle(layout).scrollMarginTop);
      if (layout.getBoundingClientRect().top < offset)
        layout.scrollIntoView({ block: 'start' });
    },
    { signal },
  );
  sidebar.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && expanded()) {
        close();
        toggle.focus();
      }
    },
    { signal },
  );
  document.addEventListener('pointerdown', dismiss, { signal });
  document.addEventListener('focusin', dismiss, { signal });
}

export function mountPage(
  root: HTMLElement,
  lockButton: HTMLButtonElement,
  services: PageServices,
) {
  root.innerHTML = template;
  function element<T extends HTMLElement>(id: string): T {
    const node = root.querySelector<T>(`#${id}`);
    if (!node) throw Error(`缺少页面元素 ${id}`);
    return node as T;
  }
  const secret = element<HTMLInputElement>('secret'),
    remember = element<HTMLInputElement>('remember'),
    form = element<HTMLFormElement>('unlock'),
    submit = element<HTMLButtonElement>('submit');
  const session = services.documentSession;
  let catalogScroll = 0;
  let current = '',
    unlocking = 0,
    disposed = false;
  const { show: status, dispose: disposeToast } = createToast(
    element('status'),
  );
  const reader = createReader(
    {
      body: element('document'),
      outline: element('outline'),
    },
    session,
    status,
    (path, anchor) => void openDocument(path, anchor),
    (title) => setPageMetadata(title, 'docs'),
    () => bundleExport.cancel(),
  );
  const events = new AbortController();
  mountCategoryMenu(root.querySelector('.library-layout')!, events.signal);
  const search = mountCatalogSearch(root.querySelector('.catalog-search')!, {
    id: 'search',
    label: '搜索文档',
    placeholder: '搜索文档全文…',
    storage: null,
    match: 'phrase',
    signal: events.signal,
  });
  mountViewSwitcher(
    root.querySelector('.catalog-views')!,
    element('files'),
    'document-catalog-view',
    events.signal,
  );
  const catalog = createCatalog(
    {
      categories: element('categories'),
      files: element('files'),
      search: search.input,
      categoryName: element('category-name'),
      categoryCount: element('category-count'),
      order: element('order-label'),
      total: element('total'),
    },
    session,
    (path) => void openDocument(path),
  );
  function catalogView(updateUrl = true) {
    const returning = Boolean(current);
    if (updateUrl) history.pushState(null, '', '#/docs');
    current = '';
    reader.clear();
    setPageMetadata('文档', 'docs');
    element('doc-catalog').hidden = false;
    element('doc-detail').hidden = true;
    catalog.render();
    if (returning) window.scrollTo({ top: catalogScroll, behavior: 'instant' });
    status('');
  }
  async function openDocument(path: string, anchor = '', updateUrl = true) {
    if (!isDocumentPath(path, config.docsDir)) return;
    if (!current) catalogScroll = window.scrollY;
    if (updateUrl && location.hash !== documentHash(path, anchor))
      history.pushState(null, '', documentHash(path, anchor));
    current = path;
    setPageMetadata('文档', 'docs');
    element('doc-catalog').hidden = true;
    element('doc-detail').hidden = false;
    await reader.show(path, anchor);
  }
  function unlockedView() {
    element('workspace').hidden = false;
    form.hidden = true;
    lockButton.hidden = false;
    catalog.reset();
  }
  function navigate() {
    if (location.hash === '#main-content') return;
    status('');
    const route = parseRoute(location.hash, config.docsDir);
    if (route.path && (session.source || session.cache?.get(route.path))) {
      if (current !== route.path)
        void openDocument(route.path, route.anchor, false);
    } else if (!route.path) catalogView(false);
  }
  async function unlock(passphrase: string, save: boolean) {
    const generation = ++unlocking;
    submit.disabled = true;
    submit.textContent = '正在解锁…';
    form.setAttribute('aria-busy', 'true');
    status(
      session.entries.length ? '正在后台检查文档更新…' : '正在解密并读取仓库…',
    );
    try {
      if (
        !(await session.unlock(passphrase, save)) ||
        disposed ||
        generation !== unlocking
      )
        return;
      secret.value = '';
      unlockedView();
      status('');
      if (current && !session.entries.some((entry) => entry.path === current))
        catalogView();
      // Cached text may have rendered before the authenticated image source existed.
      if (current)
        void openDocument(
          current,
          parseRoute(location.hash, config.docsDir).anchor,
          false,
        );
      else navigate();
    } catch (error) {
      if (generation === unlocking && !disposed)
        status(
          (session.entries.length ? '暂时无法更新，正在显示本地缓存。' : '') +
            (error instanceof Error ? error.message : String(error)),
        );
    } finally {
      if (generation === unlocking && !disposed) {
        submit.disabled = false;
        submit.textContent = '解锁文档';
        form.removeAttribute('aria-busy');
      }
    }
  }
  const disposeExport = mountDocumentExport(reader.snapshot, status);
  const bundleExport = mountBundleExport(reader.snapshot, session, status);
  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      void unlock(secret.value, remember.checked);
    },
    { signal: events.signal },
  );
  lockButton.addEventListener(
    'click',
    () => {
      unlocking++;
      session.lock();
      reader.clear();
      setPageMetadata('文档', 'docs');
      current = '';
      search.clearHistory();
      catalog.reset();
      element('workspace').hidden = true;
      form.hidden = false;
      lockButton.hidden = true;
      secret.value = '';
      submit.disabled = false;
      submit.textContent = '解锁文档';
      form.removeAttribute('aria-busy');
      status('已锁定，已清除保存的口令和文档缓存。');
    },
    { signal: events.signal },
  );
  element('back-to-docs').addEventListener('click', () => catalogView(), {
    signal: events.signal,
  });
  window.addEventListener('hashchange', navigate, { signal: events.signal });
  window.addEventListener('popstate', navigate, { signal: events.signal });
  if (session.source) {
    remember.checked = session.remembersPassphrase;
    unlockedView();
  } else restore();
  function restore() {
    const saved = session.restore();
    if (!saved) return;
    remember.checked = true;
    if (session.entries.length) unlockedView();
    void unlock(saved, true);
  }
  navigate();
  function dispose() {
    disposed = true;
    disposeToast();
    unlocking++;
    events.abort();
    disposeExport();
    bundleExport.dispose();
    catalog.dispose();
    reader.dispose();
    session.cancelPending();
  }
  return dispose;
}

import { createToast } from './toast';
import { setPageMetadata } from './page-metadata';
import { config } from './config';
import { parseRoute } from './routes';
import { mountSiteHeader } from './components/site-header';
import type { MountedPage, PageServices } from './pages/types';
import {
  clearStoredAccess,
  rememberedRepositoryPassphrase,
  repositoryStorage,
  watchStoredAccess,
} from './documents/storage';
import { documentLoading } from './components/document-loading';

const view = document.querySelector<HTMLElement>('#page-view')!;
const header = mountSiteHeader(document.querySelector('#site-header')!);
document.querySelector('#footer-brand')!.textContent = config.title;
const events = new AbortController();
const toast = createToast();
const storage = repositoryStorage();
let generation = 0;
let current: 'tools' | 'docs' | null = null;
let activePage: MountedPage | undefined;
let services: PageServices | undefined;
let disposed = false;
let hadSavedAccess = false;

function refreshAccess() {
  const saved = Boolean(rememberedRepositoryPassphrase(storage));
  const session = services?.documentSession;
  // Another tab may have locked while this page was in the back/forward cache.
  if (hadSavedAccess && !saved && session?.remembersPassphrase) {
    session.reset();
    activePage?.onLock?.();
  }
  hadSavedAccess = saved;
  header.setLockAvailable(
    Boolean(saved || session?.source || session?.remembersPassphrase),
  );
}

function lock() {
  const cleared =
    services?.documentSession.lock() ?? clearStoredAccess(storage);
  activePage?.onLock?.();
  refreshAccess();
  toast.show(
    cleared
      ? '已锁定，已清除保存的口令和文档缓存。'
      : '已关闭当前会话，未能完整清除本机数据，请检查浏览器存储。',
  );
}

async function mountDocuments() {
  const [{ mountPage }, { DocumentSession }] = await Promise.all([
    import('./pages/documents-page'),
    import('./documents/session'),
  ]);
  if (disposed) throw new DOMException('页面已销毁', 'AbortError');
  services ??= {
    documentSession: new DocumentSession(config, storage),
    onAccessChange: refreshAccess,
  };
  return () => mountPage(view, services!);
}

async function mountTools() {
  const { mountPage } = await import('./pages/tools-page');
  return () => ({ dispose: mountPage(view) });
}

function loading() {
  if (current === 'docs') {
    view.replaceChildren(documentLoading('catalog'));
    return;
  }
  const message = document.createElement('p');
  message.setAttribute('role', 'status');
  message.textContent = '正在加载…';
  view.replaceChildren(message);
}

function failed() {
  const retry = document.createElement('button');
  retry.textContent = '重试';
  retry.onclick = () => {
    current = null;
    void navigate();
  };
  view.replaceChildren(retry);
  toast.show('页面加载失败，请重试。');
}

async function navigate() {
  if (location.hash === '#main-content') return;
  const page = parseRoute(location.hash, config.docsDir).docs
    ? 'docs'
    : 'tools';
  if (page === current) return;
  toast.show('');
  current = page;
  const id = ++generation;
  activePage?.dispose();
  activePage = undefined;
  header.setPage(page);
  setPageMetadata(page === 'docs' ? '文档' : '工具', page);
  loading();
  try {
    const mount = await (page === 'docs' ? mountDocuments() : mountTools());
    if (disposed || id !== generation) return;
    activePage = mount();
  } catch {
    if (!disposed && id === generation) failed();
  }
}
header.lockButton.addEventListener('click', lock, { signal: events.signal });
watchStoredAccess(refreshAccess, events.signal);
refreshAccess();
document.querySelector('.skip-link')!.addEventListener(
  'click',
  (event) => {
    event.preventDefault();
    document.querySelector<HTMLElement>('#main-content')!.focus();
  },
  { signal: events.signal },
);
window.addEventListener('hashchange', () => void navigate(), {
  signal: events.signal,
});
window.addEventListener('popstate', () => void navigate(), {
  signal: events.signal,
});
void navigate();
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    disposed = true;
    generation++;
    toast.dispose();
    events.abort();
    activePage?.dispose();
    services?.documentSession.dispose();
  });

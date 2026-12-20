import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog, type CatalogElements } from '../src/documents/catalog';
import type { DocumentGroup } from '../src/documents/groups';
import type { DocumentSession } from '../src/documents/session';
import type { FolderAliases } from '../src/documents/types';

// Minimal DOM surface for catalog interaction and asynchronous refresh regressions.
class Element extends EventTarget {
  children: Element[] = [];
  className = '';
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  value = '';
  open = false;
  onclick?: () => void;
  private text = '';
  constructor(readonly tagName: string) {
    super();
  }
  set textContent(value: string) {
    this.text = value;
    this.children = [];
  }
  get textContent(): string {
    return (
      this.text + this.children.map((child) => child.textContent).join(' ')
    );
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  focus() {
    this.dispatchEvent(new Event('focus'));
  }
  replaceChildren() {
    this.text = '';
    this.children = [];
  }
  append(...children: Element[]) {
    this.children.push(...children);
  }
  prepend(...children: Element[]) {
    this.children.unshift(...children);
  }
  descendants(): Element[] {
    return this.children.flatMap((child) => [child, ...child.descendants()]);
  }
}
function fixture(t: { after(fn: () => void): void }) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: (name: string) => new Element(name) },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const elements = {
    categories: new Element('div'),
    categoryName: new Element('span'),
    categoryCount: new Element('span'),
    focusCategory() {
      this.categories.focus();
    },
    order: new Element('span'),
    search: new Element('input'),
    files: new Element('div'),
    total: new Element('span'),
  };
  const entry = { path: 'docs/topic/main.md', sha: 'sha' };
  let calls = 0;
  let resolve: ((failures: string[]) => void) | undefined;
  const session = {
    source: null as object | null,
    folders: undefined as FolderAliases | undefined,
    config: { docsDir: 'docs', repo: 'repo' },
    entries: [entry],
    lastReadAt: (_path: string) => 0,
    preview: (_path: string) => ({
      title: '缓存主文档',
      text: '缓存摘要',
      standalone: true,
      searchText: '正文',
    }),
    groups: (): DocumentGroup[] => [{ entry, children: [] }],
    buildIndex: () => {
      calls++;
      return new Promise<string[]>((done) => {
        resolve = done;
      });
    },
  };
  const catalog = createCatalog(
    elements as unknown as CatalogElements,
    session as unknown as DocumentSession,
    () => {},
  );
  t.after(catalog.dispose);
  return {
    elements,
    session,
    catalog,
    calls: () => calls,
    finish: async (failures: string[]) => {
      resolve?.(failures);
      await new Promise((done) => setImmediate(done));
    },
  };
}

test('restoring cached catalog before repository connection does not attempt indexing or report failures', (t) => {
  const { catalog, elements, calls } = fixture(t);
  catalog.reset();
  assert.equal(calls(), 0);
  assert.match(elements.files.textContent, /缓存主文档/);
  assert.doesNotMatch(elements.files.textContent, /暂未更新|查看详情/);
});

test('background indexing preserves cached cards and permits cached full-text search', async (t) => {
  const { catalog, elements, session, finish } = fixture(t);
  session.source = {};
  catalog.reset();
  assert.match(elements.files.textContent, /缓存主文档/);
  assert.match(elements.total.textContent, /更新中/);
  elements.search.value = '正文';
  elements.search.dispatchEvent(new Event('input'));
  assert.match(elements.files.textContent, /缓存主文档/);
  await finish([]);
  assert.doesNotMatch(elements.total.textContent, /更新中/);
  assert.match(elements.files.textContent, /缓存主文档/);
});

test('real indexing failures use collapsed details and retry removes the notice after success', async (t) => {
  const { catalog, elements, session, finish, calls } = fixture(t);
  session.source = {};
  catalog.reset();
  await finish(Array.from({ length: 65 }, (_, i) => `docs/failed-${i}.md`));
  const notice = elements.files.children.find(
    (child) => child.className === 'document-index-notice',
  )!;
  assert.ok(notice);
  const details = notice.children.find((child) => child.tagName === 'details')!;
  assert.equal(details.open, false);
  assert.equal(
    details.descendants().filter((child) => child.tagName === 'li').length,
    65,
  );
  assert.match(elements.files.textContent, /缓存主文档/);
  notice.descendants().find((child) => child.tagName === 'button')!.onclick!();
  assert.equal(calls(), 2);
  assert.equal(
    elements.files.children.some(
      (child) => child.className === 'document-index-notice',
    ),
    false,
  );
  await finish([]);
  assert.doesNotMatch(elements.files.textContent, /暂未更新|查看详情/);
});

test('title matches for Git precede newer body and path matches in the catalog', (t) => {
  const { catalog, elements, session } = fixture(t);
  const body = { path: 'docs/workflow.md', sha: 'body', modifiedAt: 4 };
  const path = { path: 'docs/git-notes.md', sha: 'path', modifiedAt: 3 };
  const main = { path: 'docs/guide.md', sha: 'main', modifiedAt: 1 };
  const parent = { path: 'docs/tools/main.md', sha: 'parent', modifiedAt: 2 };
  const child = { path: 'docs/tools/version-control.md', sha: 'child' };
  const previews = {
    [body.path]: {
      title: '工作流程',
      text: '使用 git',
      standalone: true,
      searchText: '',
    },
    [path.path]: { title: '笔记', text: '', standalone: true, searchText: '' },
    [main.path]: {
      title: 'Git 指南',
      text: '',
      standalone: true,
      searchText: '',
    },
    [parent.path]: {
      title: '开发工具',
      text: '',
      standalone: true,
      searchText: '',
    },
    [child.path]: {
      title: 'Git 配置',
      text: '',
      standalone: false,
      searchText: '',
    },
  };
  session.preview = (path) => previews[path];
  session.groups = () => [
    { entry: body, children: [] },
    { entry: path, children: [] },
    { entry: main, children: [] },
    { entry: parent, children: [child] },
  ];
  const resultPaths = () =>
    elements.files.children.map((card) => card.dataset.path);

  catalog.reset();
  assert.deepEqual(resultPaths(), [
    body.path,
    path.path,
    parent.path,
    main.path,
  ]);

  elements.search.value = ' git ';
  elements.search.dispatchEvent(new Event('input'));
  assert.deepEqual(resultPaths(), [
    parent.path,
    main.path,
    body.path,
    path.path,
  ]);

  // Reading a child promotes its parent, and newer changes can overtake it.
  const readingTimes: Record<string, number> = {
    [child.path]: 5,
    [body.path]: 6,
    [main.path]: 7,
  };
  session.lastReadAt = (path: string) => readingTimes[path] ?? 0;
  catalog.render();
  assert.deepEqual(resultPaths(), [
    main.path,
    parent.path,
    body.path,
    path.path,
  ]);
  elements.search.value = '';
  elements.search.dispatchEvent(new Event('input'));
  assert.deepEqual(resultPaths(), [
    main.path,
    body.path,
    parent.path,
    path.path,
  ]);
  path.modifiedAt = 8;
  catalog.render();
  assert.deepEqual(resultPaths(), [
    path.path,
    main.path,
    body.path,
    parent.path,
  ]);
});

test('folder aliases label categories, mobile selection and cards without changing paths or child counts', (t) => {
  const { catalog, elements, session } = fixture(t);
  const main = { path: 'docs/operations/observability/main.md', sha: 'one' };
  const child = { path: 'docs/operations/observability/part.md', sha: 'two' };
  const other = { path: 'docs/other/main.md', sha: 'three' };
  session.groups = () => [
    { entry: main, children: [child] },
    { entry: other, children: [] },
  ];
  session.folders = {
    sha: 'version',
    names: {
      operations: '工程与运维',
      'operations/observability': '可观测性',
      other: '工程与运维',
    },
  };
  catalog.reset();
  const option = elements.categories.children[1];
  assert.equal(option.value, 'docs/operations');
  assert.match(option.textContent, /工程与运维/);
  option.onclick!();
  assert.equal(elements.categoryName.textContent, '工程与运维');
  assert.equal(elements.categoryCount.textContent, '1');
  const card = elements.files.children[0];
  assert.equal(card.dataset.path, main.path);
  assert.match(card.textContent, /工程与运维.*可观测性/);
  for (const query of [
    '可观测性',
    '工程与运维',
    'observability',
    'operations',
  ]) {
    elements.search.value = query;
    elements.search.dispatchEvent(new Event('input'));
    assert.equal(elements.files.children[0].dataset.path, main.path);
    if (query === '可观测性')
      assert.doesNotMatch(elements.files.textContent, /命中/);
  }
  session.folders = undefined;
  catalog.render();
  assert.equal(elements.categoryName.textContent, 'operations');
  assert.match(elements.files.textContent, /observability/);
});

test('mobile count tracks matching main documents while category options retain their totals', (t) => {
  const { catalog, elements, session } = fixture(t);
  const root = { path: 'docs/README.md', sha: 'root' };
  const child = { path: 'docs/topic/sub/nested.md', sha: 'child' };
  const other = { path: 'docs/topic/other.md', sha: 'other' };
  session.groups = () => [
    { entry: session.entries[0], children: [child] },
    { entry: root, children: [] },
    { entry: other, children: [] },
  ];
  catalog.reset();
  assert.equal(elements.categoryCount.textContent, '3');
  const buttons = elements.categories.children;
  const optionCounts = () =>
    elements.categories.children.map(
      (button) => button.children.at(-1)?.textContent,
    );
  assert.deepEqual(optionCounts(), ['3', '2', '1']);
  assert.match(buttons[2].textContent, /根目录/);
  buttons[1].onclick!();
  assert.equal(elements.categoryName.textContent, 'topic');
  assert.equal(elements.categoryCount.textContent, '2');
  assert.equal(buttons[1].attributes.get('aria-pressed'), 'true');
  assert.match(elements.total.textContent, /2 \/ 3 篇主文档/);
  elements.search.value = 'other.md';
  elements.search.dispatchEvent(new Event('input'));
  assert.equal(elements.files.children.length, 1);
  assert.equal(elements.files.children[0].dataset.path, other.path);
  assert.equal(elements.categoryCount.textContent, '匹配 1 篇');
  assert.deepEqual(optionCounts(), ['3', '2', '1']);
  assert.equal(elements.order.textContent, '标题匹配优先');
  elements.search.value = '';
  elements.search.dispatchEvent(new Event('input'));
  assert.equal(elements.categoryName.textContent, 'topic');
  assert.equal(elements.categoryCount.textContent, '2');
  elements.search.value = 'readme';
  elements.search.dispatchEvent(new Event('input'));
  assert.match(elements.files.textContent, /没有匹配/);
  assert.equal(elements.categoryCount.textContent, '匹配 0 篇');
  assert.deepEqual(optionCounts(), ['3', '2', '1']);
  let focused = false;
  elements.categories.addEventListener('focus', () => (focused = true), {
    once: true,
  });
  elements.files.descendants().find((node) => node.textContent === '清除筛选')!
    .onclick!();
  assert.ok(focused);
  assert.equal(elements.search.value, '');
  assert.equal(elements.categoryName.textContent, '全部文档');
  assert.equal(elements.categoryCount.textContent, '3');
  assert.equal(elements.files.children.length, 3);
  assert.equal(elements.order.textContent, '最近阅读与更新');
});

test('only matching children are linked under the parent with its own date', (t) => {
  const { catalog, elements, session } = fixture(t);
  const entry = {
    ...session.entries[0],
    modifiedAt: Date.UTC(2025, 2, 20, 12),
  };
  const children = ['mobile', 'desktop'].map((name) => ({
    path: 'docs/topic/' + name + '.md',
    sha: name,
    modifiedAt: Date.UTC(2026, 1, 1),
  }));
  session.groups = () => [{ entry, children }];
  session.preview = (path) => ({
    title: path.split('/').pop()!,
    text: '',
    searchText: '',
    standalone: path === entry.path,
  });
  catalog.reset();
  const links = () =>
    elements.files
      .descendants()
      .filter((node) => node.tagName === 'a')
      .map((node) => node.textContent);
  assert.deepEqual(links(), ['main.md', 'mobile.md', 'desktop.md']);
  assert.match(elements.files.textContent, /2025/);
  assert.doesNotMatch(elements.files.textContent, /2026/);
  elements.search.value = 'MOBILE';
  elements.search.dispatchEvent(new Event('input'));
  assert.equal(elements.files.children[0].dataset.path, entry.path);
  assert.match(elements.files.textContent, /命中 1 篇子文档/);
  assert.deepEqual(links(), ['main.md', 'mobile.md']);
  elements.search.value = 'main.md';
  elements.search.dispatchEvent(new Event('input'));
  assert.deepEqual(links(), ['main.md']);
  assert.doesNotMatch(elements.files.textContent, /篇子文档/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog, type CatalogElements } from '../src/documents/catalog';
import type { DocumentGroup } from '../src/documents/groups';
import type { DocumentSession } from '../src/documents/session';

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
    search: new Element('input'),
    files: new Element('div'),
    total: new Element('span'),
  };
  const entry = { path: 'docs/topic/main.md', sha: 'sha' };
  let calls = 0;
  let resolve: ((failures: string[]) => void) | undefined;
  const session = {
    source: null as object | null,
    config: { docsDir: 'docs', repo: 'repo' },
    entries: [entry],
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
});

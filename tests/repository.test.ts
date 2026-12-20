import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Repository } from '../src/documents/repository';
import {
  documentFolders,
  loadFolderAliases,
  parseFolderAliases,
} from '../src/documents/folders';

const config = { owner: 'owner', repo: 'private-tech' };

test('the optional alias file is read only at the configured root and never listed as a document', async (t) => {
  const ref = 'c'.repeat(40);
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(String(url));
    if (String(url).includes('commits?per_page=1'))
      return Response.json([{ sha: ref }]);
    if (String(url).includes('git/trees/'))
      return Response.json({
        tree: [
          'folders.json',
          'knowledge/docs/folders.json',
          'knowledge/docs/mac/guide.md',
        ].map((path) => ({ path, type: 'blob', sha: 'v1' })),
      });
    return Response.json({ mac: '桌面应用' });
  });
  for (const docsDir of ['', 'knowledge/docs', 'other']) {
    const repo = new Repository({ ...config, docsDir }, 'test');
    const entries = await repo.list();
    assert.deepEqual(
      entries.map((entry) => entry.path),
      docsDir === 'other' ? [] : ['knowledge/docs/mac/guide.md'],
    );
    const before = calls.length;
    const folders = await loadFolderAliases(repo);
    if (docsDir === 'other') {
      assert.equal(calls.length, before);
      assert.equal(folders, undefined);
      continue;
    }
    const file = docsDir ? docsDir + '/folders.json' : 'folders.json';
    assert.ok(calls.at(-1)?.endsWith('/contents/' + file + '?ref=' + ref));
    assert.deepEqual(folders, { sha: 'v1', names: { mac: '桌面应用' } });
    assert.equal(await loadFolderAliases(repo, folders), folders);
    assert.equal(calls.length, before + 1);
  }
});

test('aliases use exact relative directory paths with a per-level fallback', () => {
  const folders = parseFolderAliases('version', {
    mac: ' 桌面应用 ',
    'mac/setup': '安装',
    'dev/setup': '开发环境',
    '/bad': 'X',
    'bad/': 'Y',
    'a/../b': 'Z',
    missing: ' ',
    nonString: 123,
  });
  assert.deepEqual(folders?.names, {
    mac: '桌面应用',
    'mac/setup': '安装',
    'dev/setup': '开发环境',
  });
  assert.deepEqual(
    documentFolders('knowledge/docs/mac/setup/a.md', 'knowledge/docs', folders),
    ['桌面应用', '安装'],
  );
  assert.deepEqual(documentFolders('dev/setup/a.md', '', folders), [
    'dev',
    '开发环境',
  ]);
  assert.deepEqual(documentFolders('docs/toString/a.md', 'docs', folders), [
    'toString',
  ]);
  assert.deepEqual(documentFolders('docs/a.md', 'docs', folders), []);
  assert.equal(parseFolderAliases('version', ['bad']), undefined);
});

test('bad or unreadable alias files fall back to raw folders without blocking reading', async (t) => {
  const repo = new Repository(config, 'test');
  repo.foldersFile = { path: 'docs/folders.json', sha: 'new' };
  const old = { sha: 'old', names: { mac: '桌面应用' } };
  t.mock.method(globalThis, 'fetch', async () => new Response('{invalid'));
  assert.equal(await loadFolderAliases(repo, old), undefined);
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('', { status: 404 }),
  );
  assert.equal(await loadFolderAliases(repo, old), undefined);
});

test('large private images retain every binary byte using authenticated raw requests', async (t) => {
  const bytes = new Uint8Array(2_400_000);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
  const repository = new Repository(config, 'test-token');
  repository.ref = 'commit-sha';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(
      url,
      'https://api.github.com/repos/owner/private-tech/contents/assets/architecture/overview.png?ref=commit-sha',
    );
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    assert.equal(options.headers.Accept, 'application/vnd.github.raw+json');
    assert.equal(options.cache, 'default');
    assert.equal(options.signal.aborted, false);
    return new Response(bytes);
  });
  const image = await repository.file(
    'assets/architecture/overview.png',
    false,
  );
  assert.equal(image.path, 'assets/architecture/overview.png');
  assert.equal(image.encoding, 'base64');
  assert.deepEqual(Buffer.from(image.content, 'base64'), Buffer.from(bytes));
});

test('Markdown still loads as text and image failures propagate', async (t) => {
  const repository = new Repository(config, 'test-token');
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options?.cache, 'default');
    return new Response('# 文档');
  });
  assert.equal(await repository.file('docs/example.md'), '# 文档');
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('', { status: 403 }),
  );
  await assert.rejects(
    repository.file('assets/image.png', false),
    /访问被拒绝/,
  );
});

test('closing the repository aborts pending image requests', async (t) => {
  const repository = new Repository(config, 'test-token');
  t.mock.method(
    globalThis,
    'fetch',
    (_url, options) =>
      new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
      }),
  );
  const loading = repository.file('assets/image.png', false);
  repository.close();
  await assert.rejects(loading, { name: 'AbortError' });
});

test('image cache pins versions, shares downloads and clears on close', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response(new Uint8Array([1, 2, 3]));
  });
  const repository = new Repository(config, 'token');
  repository.ref = 'one';
  await Promise.all([
    repository.file('assets/a.png', false),
    repository.file('assets/a.png', false),
  ]);
  await repository.file('assets/a.png', false);
  assert.equal(calls, 1);
  repository.ref = 'two';
  await repository.file('assets/a.png', false);
  assert.equal(calls, 2);
  repository.close();
  await assert.rejects(repository.file('assets/a.png', false), {
    name: 'AbortError',
  });
  const other = new Repository(config, 'token');
  other.ref = 'two';
  await other.file('assets/a.png', false);
  assert.equal(calls, 3);
});

test('unlock listing does not wait for per-document modification times', async (t) => {
  const calls: { url: string; cache: RequestCache | undefined }[] = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url: String(url), cache: options?.cache });
    if (String(url).includes('commits?per_page=1'))
      return Response.json([{ sha: 'a'.repeat(40) }]);
    if (String(url).includes('git/trees/'))
      return Response.json({
        tree: [{ path: 'docs/a.md', sha: 'blob', type: 'blob' }],
      });
    return Response.json([
      { commit: { committer: { date: '2026-11-04T00:00:00Z' } } },
    ]);
  });
  const repository = new Repository(config, 'token');
  const entries = await repository.list();
  assert.equal(calls.length, 2);
  assert.equal(entries[0].modifiedAt, undefined);
  await repository.modificationTimes(entries);
  assert.equal(calls.length, 3);
  assert.match(calls[2].url, /sha=a{40}/);
  assert.equal(calls[2].cache, 'default');
  assert.equal(entries[0].modifiedAt, Date.parse('2026-11-04T00:00:00Z'));
});

test('listing preserves cached sorting times and only queries changed files in a new snapshot', async (t) => {
  const head = 'b'.repeat(40);
  let queries = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).includes('commits?per_page=1'))
      return Response.json([{ sha: head }]);
    if (String(url).includes('git/trees/'))
      return Response.json({
        tree: [
          { path: 'docs/a.md', sha: 'new', type: 'blob' },
          { path: 'docs/b.md', sha: 'same', type: 'blob' },
        ],
      });
    queries++;
    return Response.json([
      { commit: { committer: { date: '2026-11-06T00:00:00Z' } } },
    ]);
  });
  const repository = new Repository(config, 'token');
  const entries = await repository.list([
    { path: 'docs/a.md', sha: 'old', modifiedAt: 100, modifiedRef: 'old' },
    { path: 'docs/b.md', sha: 'same', modifiedAt: 200, modifiedRef: 'old' },
  ]);
  assert.deepEqual(
    entries.map((x) => x.modifiedAt),
    [100, 200],
  );
  assert.equal(queries, 0);
  await repository.modificationTimes(entries);
  assert.equal(queries, 1);
  assert.deepEqual(
    entries.map((entry) => entry.modifiedAt),
    [Date.parse('2026-11-06T00:00:00Z'), 200],
  );
  assert.ok(entries.every((x) => x.modifiedRef === head));
});

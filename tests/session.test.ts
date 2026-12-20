import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DocumentSession, PASSPHRASE_KEY } from '../src/documents/session';
import {
  clearStoredAccess,
  DOCUMENT_CACHE_KEY,
  rememberedRepositoryPassphrase,
} from '../src/documents/storage';
import type {
  BrowserStorage,
  DocumentSource,
  DocumentEntry,
  RepositoryImage,
} from '../src/documents/types';
const config = {
  owner: 'owner',
  repo: 'repo',
  docsDir: 'docs',
  tokenBox: 'encrypted',
};
function storage(): BrowserStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}
function source(
  entries: DocumentEntry[],
): DocumentSource & { closed: boolean } {
  return {
    closed: false,
    list: async () => entries,
    file: ((path: string, raw = true) =>
      Promise.resolve(
        raw ? '# ' + path : { path, encoding: 'base64', content: '' },
      )) as DocumentSource['file'],
    close() {
      this.closed = true;
    },
  };
}
test('locking directly from the tools catalog forgets sync access and documents only', () => {
  const store = storage();
  store.setItem(PASSPHRASE_KEY, 'remembered');
  store.setItem(DOCUMENT_CACHE_KEY, 'cached');
  store.setItem('tool-clipboard-content', 'local entries');
  store.setItem('tool-draft', 'draft');
  assert.equal(rememberedRepositoryPassphrase(store), 'remembered');
  assert.equal(clearStoredAccess(store), true);
  assert.equal(rememberedRepositoryPassphrase(store), null);
  assert.equal(store.getItem(DOCUMENT_CACHE_KEY), null);
  assert.equal(store.getItem('tool-clipboard-content'), 'local entries');
  assert.equal(store.getItem('tool-draft'), 'draft');
});

test('a failed passphrase removal is reported and does not prevent cache cleanup', () => {
  const store = storage();
  store.setItem(DOCUMENT_CACHE_KEY, 'cached');
  const remove = store.removeItem;
  store.removeItem = (key) => {
    if (key === PASSPHRASE_KEY) throw Error('blocked');
    remove(key);
  };
  assert.equal(clearStoredAccess(store), false);
  assert.equal(store.getItem(DOCUMENT_CACHE_KEY), null);
});

test('external locking resets the reader without erasing a newer login in another tab', async () => {
  const store = storage();
  const first = source([{ path: 'docs/a.md', sha: 'one' }]);
  const session = new DocumentSession(
    config,
    store,
    () => first,
    async () => 'token',
  );
  await session.unlock('old', true);
  session.record('docs/a.md', 'body', { text: 'summary' });
  store.setItem(PASSPHRASE_KEY, 'new');
  store.setItem(DOCUMENT_CACHE_KEY, 'new cache');
  session.reset();
  assert.equal(first.closed, true);
  assert.equal(session.source, null);
  assert.equal(session.remembersPassphrase, false);
  assert.equal(session.preview('docs/a.md'), undefined);
  assert.equal(session.cache?.get('docs/a.md'), undefined);
  assert.equal(rememberedRepositoryPassphrase(store), 'new');
  assert.equal(store.getItem(DOCUMENT_CACHE_KEY), 'new cache');
});

test('remembered session restores summaries offline and invalidates changed SHA', async () => {
  const store = storage();
  const first = source([{ path: 'docs/a.md', sha: 'one' }]);
  const session = new DocumentSession(
    config,
    store,
    () => first,
    async () => 'token',
  );
  assert.ok(await session.unlock('password', true));
  session.record('docs/a.md', '# A', {
    title: 'A',
    text: 'summary',
    standalone: false,
  });
  const restored = new DocumentSession(
    config,
    store,
    () => source([{ path: 'docs/a.md', sha: 'two' }]),
    async () => 'token',
  );
  assert.equal(restored.restore(), 'password');
  assert.equal(restored.preview('docs/a.md')?.text, 'summary');
  assert.equal(restored.preview('docs/a.md')?.standalone, false);
  assert.equal(await restored.read('docs/a.md'), '# A');
  assert.equal(await restored.read('docs/a.md'), '# A');
  await restored.unlock('password', true);
  assert.equal(restored.preview('docs/a.md'), undefined);
  restored.lock();
  assert.equal(store.getItem(PASSPHRASE_KEY), null);
  assert.equal(restored.entries.length, 0);
  assert.equal(restored.cache?.get('docs/a.md'), undefined);
});
test('remembered folder names restore offline and update independently from Markdown', async () => {
  const store = storage();
  const file = { path: 'docs/folders.json', sha: 'v1' };
  let reads = 0;
  function session(foldersFile?: DocumentEntry) {
    const repo = Object.assign(source([]), { foldersFile });
    repo.file = (async () => {
      reads++;
      return JSON.stringify({
        macos: file.sha === 'v1' ? '桌面应用' : '桌面工具',
      });
    }) as DocumentSource['file'];
    return new DocumentSession(
      config,
      store,
      () => repo,
      async () => 'token',
    );
  }
  const first = session(file);
  await first.unlock('secret', true);
  await first.buildIndex();
  first.dispose();
  const restored = session(file);
  restored.restore();
  assert.equal(restored.folders?.names.macos, '桌面应用');
  await restored.unlock('secret', true);
  await restored.buildIndex();
  assert.equal(reads, 1);
  file.sha = 'v2';
  const changed = session(file);
  changed.restore();
  await changed.unlock('secret', true);
  await changed.buildIndex();
  assert.equal(changed.folders?.names.macos, '桌面工具');
  assert.equal(reads, 2);
  const removed = session();
  removed.restore();
  await removed.unlock('secret', true);
  await removed.buildIndex();
  assert.equal(removed.folders, undefined);
  assert.equal(removed.cache?.data.folders, undefined);
});

test('locking during a folder request discards late aliases and leaves no cache', async () => {
  const store = storage();
  const repo = Object.assign(source([]), {
    foldersFile: { path: 'docs/folders.json', sha: 'v1' },
  });
  const pending = Promise.withResolvers<string>();
  repo.file = (() => pending.promise) as DocumentSource['file'];
  const session = new DocumentSession(
    config,
    store,
    () => repo,
    async () => 'token',
  );
  await session.unlock('secret', true);
  const indexing = session.buildIndex();
  session.lock();
  pending.resolve('{"macos":"桌面应用"}');
  await indexing.catch((error) => assert.equal(error.name, 'AbortError'));
  assert.equal(session.folders, undefined);
  assert.equal(store.getItem(DOCUMENT_CACHE_KEY), null);
});

test('locking during index request prevents late unlock and closes candidate', async () => {
  let resolve!: (value: DocumentEntry[]) => void;
  const candidate = source([]);
  candidate.list = () =>
    new Promise((done) => {
      resolve = done;
    });
  const session = new DocumentSession(
    config,
    storage(),
    () => candidate,
    async () => 'token',
  );
  const pending = session.unlock('secret', true);
  await Promise.resolve();
  session.lock();
  resolve([{ path: 'docs/a.md', sha: 'sha' }]);
  assert.equal(await pending, false);
  assert.equal(session.source, null);
  assert.equal(candidate.closed, true);
});
test('failed refresh preserves existing readable session and non-remembered access clears persistent content', async () => {
  const first = source([{ path: 'docs/a.md', sha: 'one' }]);
  let next: DocumentSource = first;
  const store = storage();
  const session = new DocumentSession(
    config,
    store,
    () => next,
    async () => 'token',
  );
  await session.unlock('secret', true);
  session.record('docs/a.md', 'body', { text: 'summary' });
  next = source([]);
  next.list = async () => {
    throw Error('offline');
  };
  await assert.rejects(session.unlock('secret', true), /offline/);
  assert.equal(await session.read('docs/a.md'), 'body');
  assert.equal(first.closed, false);
  next = source([{ path: 'docs/a.md', sha: 'one' }]);
  await session.unlock('secret', false);
  assert.equal(store.getItem(PASSPHRASE_KEY), null);
  assert.equal(session.cache?.get('docs/a.md'), undefined);
  assert.equal(first.closed, true);
  session.dispose();
  assert.equal(session.source, null);
});

test('leaving a route invalidates pending unlock while keeping the active session and remember preference', async () => {
  const first = source([{ path: 'docs/a.md', sha: 'one' }]);
  let next = first;
  const session = new DocumentSession(
    config,
    storage(),
    () => next,
    async () => 'token',
  );
  await session.unlock('secret', false);
  assert.equal(session.remembersPassphrase, false);
  next = source([]);
  let resolve!: (entries: DocumentEntry[]) => void;
  next.list = () =>
    new Promise((done) => {
      resolve = done;
    });
  const pending = session.unlock('secret', true);
  await Promise.resolve();
  session.cancelPending();
  resolve([{ path: 'docs/b.md', sha: 'two' }]);
  assert.equal(await pending, false);
  assert.equal(session.source, first);
  assert.equal(first.closed, false);
  assert.equal(next.closed, true);
  assert.equal(session.remembersPassphrase, false);
  assert.equal(await session.read('docs/a.md'), '# docs/a.md');
  session.dispose();
});

test('concurrent indexing and reading share a document request without retaining failed reads', async () => {
  const candidate = source([{ path: 'docs/a.md', sha: 'one' }]);
  let calls = 0;
  candidate.file = (() => {
    calls++;
    return Promise.resolve('# A');
  }) as DocumentSource['file'];
  const session = new DocumentSession(
    config,
    null,
    () => candidate,
    async () => 'token',
  );
  await session.unlock('secret', false);
  assert.deepEqual(
    await Promise.all([session.read('docs/a.md'), session.read('docs/a.md')]),
    ['# A', '# A'],
  );
  assert.equal(calls, 1);
  candidate.file = (() =>
    Promise.reject(Error('offline'))) as DocumentSource['file'];
  await assert.rejects(session.read('docs/b.md'), /offline/);
  candidate.file = (() => Promise.resolve('retry')) as DocumentSource['file'];
  assert.equal(await session.read('docs/b.md'), 'retry');
  session.dispose();
});

test('reading times follow the session and are restored only with remembered access', async (t) => {
  const store = storage();
  const a = { path: 'docs/a.md', sha: 'one' };
  const b = { path: 'docs/b.md', sha: 'two' };
  let entries = [a, b];
  const create = () =>
    new DocumentSession(
      config,
      store,
      () => source(entries),
      async () => 'token',
    );
  const session = create();
  await session.unlock('secret', true);
  await session.buildIndex();
  assert.equal(session.lastReadAt(a.path), 0);
  t.mock.method(Date, 'now', () => 100);
  session.recordReading(a.path);
  session.recordReading('docs/missing.md');
  assert.equal(session.lastReadAt(a.path), 100);
  assert.equal(session.lastReadAt('docs/missing.md'), 0);
  session.dispose();
  const restored = create();
  assert.equal(restored.restore(), 'secret');
  assert.equal(restored.lastReadAt(a.path), 100);
  entries = [{ ...a, sha: 'updated' }, b];
  await restored.unlock('secret', true);
  assert.equal(restored.lastReadAt(a.path), 100);
  restored.recordReading(b.path);
  entries = [a];
  await restored.unlock('secret', false);
  assert.equal(restored.lastReadAt(b.path), 0);
  assert.equal(restored.lastReadAt(a.path), 100);
  assert.equal(store.getItem(DOCUMENT_CACHE_KEY), null);
  assert.equal(create().restore(), null);
  restored.lock();
  assert.equal(restored.lastReadAt(a.path), 0);
});

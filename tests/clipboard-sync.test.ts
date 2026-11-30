import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addCategory,
  addEntry,
  createClipboard,
} from '../src/tools/clipboard/model';
import {
  clipboardFiles,
  mergeClipboards,
  readClipboardFiles,
} from '../src/tools/clipboard/sync-data';
import { openClipboardRepository } from '../src/tools/clipboard/sync-repository';

import { openClipboardStorage } from '../src/tools/clipboard/storage';

const unexpectedConflict = async (): Promise<never> => {
  throw Error('Unexpected conflict');
};

test('first sync combines categories by name and preserves local selection, order and remote duplicate IDs', async () => {
  const local = createClipboard();
  addCategory(local, '工作', 'local-work');
  addEntry(local, '本机', 'local-item');
  addEntry(local, '多行\n正文', 'local-duplicate');
  const remote = createClipboard();
  addCategory(remote, '工作', 'remote-work');
  addEntry(remote, '多行\n正文', 'remote-duplicate');
  addEntry(remote, '仓库', 'remote-item');
  addCategory(remote, '空类目', 'empty');
  const merged = await mergeClipboards(null, local, remote, unexpectedConflict);
  assert.equal(merged.activeId, 'remote-work');
  assert.deepEqual(
    merged.categories[1].entries.map(({ id }) => id),
    ['local-item', 'remote-duplicate', 'remote-item'],
  );
  const files = clipboardFiles(merged);
  assert.equal(files.size, 3);
  const work = JSON.parse(files.get('category-remote-work.json')!);
  assert.equal(work.id, 'remote-work');
  assert.equal(
    work.entries.find(({ id }: { id: string }) => id === 'local-duplicate'),
    undefined,
  );
  assert.deepEqual(
    work.entries.find(({ id }: { id: string }) => id === 'remote-duplicate'),
    {
      id: 'remote-duplicate',
      text: '多行\n正文',
    },
  );
  assert.deepEqual(JSON.parse(files.get('category-empty.json')!).entries, []);
  assert.deepEqual(clipboardFiles(readClipboardFiles(files)), files);
});

test('three-way sync merges independent changes and asks for edit/edit and delete/edit decisions', async () => {
  const base = createClipboard();
  for (const id of ['deleted', 'both', 'edit-delete', 'independent'])
    addEntry(base, id, id);
  const local = structuredClone(base);
  local.categories[0].entries.splice(0, 1);
  local.categories[0].entries[0].text = '本机编辑';
  local.categories[0].entries.splice(1, 1);
  addEntry(local, '本机新增', 'added');
  const remote = structuredClone(base);
  remote.categories[0].entries[1].text = '仓库编辑';
  remote.categories[0].entries[2].text = '仓库保留';
  remote.categories[0].entries[3].text = '仓库独立编辑';
  const conflicts: string[] = [];
  const merged = await mergeClipboards(
    base,
    local,
    remote,
    async ({ local, remote }) => {
      conflicts.push(remote!.text);
      return local ? 'local' : 'remote';
    },
  );
  assert.deepEqual(conflicts, ['仓库编辑', '仓库保留']);
  assert.deepEqual(
    merged.categories[0].entries.map(({ text }) => text),
    ['本机编辑', '仓库独立编辑', '本机新增', '仓库保留'],
  );
});

test('checked writes batch only changed clipboard paths and detect a competing default-branch commit', async () => {
  let head = 'original';
  const writes: { method: string; path: string; body: unknown }[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const path = String(input).replace(
      'https://api.github.com/repos/owner/private',
      '',
    );
    const method = init!.method!;
    if (method !== 'GET')
      writes.push({ method, path, body: JSON.parse(init!.body as string) });
    if (!path)
      return Response.json({ id: 42, private: true, default_branch: 'main' });
    if (path === '/git/ref/heads/main')
      return Response.json({ object: { sha: head } });
    if (path === '/git/commits/original')
      return Response.json({ tree: { sha: 'original-tree' } });
    if (path === '/git/trees/original-tree') return Response.json({ tree: [] });
    if (path === '/git/trees') return Response.json({ sha: 'commit-tree' });
    if (path === '/git/commits') return Response.json({ sha: 'sync-commit' });
    if (path === '/git/refs/heads/main') {
      head = 'competing';
      return new Response(null, { status: 422 });
    }
    throw Error('Unexpected API request: ' + path);
  };
  const repository = await openClipboardRepository(
    { owner: 'owner', repo: 'private' },
    'test',
    new AbortController().signal,
    mockFetch,
  );
  const snapshot = await repository.read();
  snapshot.files.set('category-default.json', 'previous content');
  const state = createClipboard();
  addEntry(state, '更新条目', 'entry');
  const files = clipboardFiles(state);
  assert.equal(await repository.write(snapshot, files), false);
  assert.deepEqual(writes, [
    {
      method: 'POST',
      path: '/git/trees',
      body: {
        base_tree: 'original-tree',
        tree: [
          {
            path: 'tool_data/clipboard/category-default.json',
            mode: '100644',
            type: 'blob',
            content: files.get('category-default.json'),
          },
        ],
      },
    },
    {
      method: 'POST',
      path: '/git/commits',
      body: {
        message: 'Sync clipboard',
        tree: 'commit-tree',
        parents: ['original'],
      },
    },
    {
      method: 'PATCH',
      path: '/git/refs/heads/main',
      body: { sha: 'sync-commit', force: false },
    },
  ]);
});

test('refuses to sync a public repository or overwrite malformed remote files', async () => {
  const fetchPublic: typeof fetch = async () =>
    Response.json({ id: 42, private: false, default_branch: 'main' });
  await assert.rejects(
    openClipboardRepository(
      { owner: 'owner', repo: 'public' },
      'test',
      new AbortController().signal,
      fetchPublic,
    ),
    /私有仓库/,
  );
  assert.throws(
    () =>
      readClipboardFiles(
        new Map([
          [
            'category-wrong.json',
            clipboardFiles(createClipboard()).get('category-default.json')!,
          ],
        ]),
      ),
    /类目文件名与 ID 不匹配/,
  );
});

test('saving a synchronized baseline keeps it isolated from later local edits', (context) => {
  const data = new Map<string, string>();
  const descriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'localStorage',
  );
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    },
  });
  context.after(() => {
    if (descriptor)
      Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const storage = openClipboardStorage();
  const local = storage.state;
  addEntry(local, '同步前', 'entry');
  storage.save(local, { target: 'repo@main', state: local });
  local.categories[0].entries[0].text = '后来修改';
  storage.save(local);
  assert.equal(
    storage.baseFor('repo@main')?.categories[0].entries[0].text,
    '同步前',
  );
  assert.equal(
    openClipboardStorage().baseFor('repo@main')?.categories[0].entries[0].text,
    '同步前',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSearchHistory } from '../src/search-history';

function memoryStorage(raw?: string) {
  const data = new Map<string, string>();
  const key = 'tool-search-history';
  if (raw) data.set(key, raw);
  const store = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
  return { store, key };
}

test('recent searches keep the latest spelling and five distinct queries across reloads', () => {
  const storage = memoryStorage();
  const history = createSearchHistory({ storage });
  for (const value of [
    'PDF',
    'ＪＳＯＮ 修复',
    '日期',
    '图片',
    '字符串',
    ' Json  \t修复 ',
    'md',
  ])
    history.add(value);
  assert.deepEqual(history.list(), [
    'md',
    'Json 修复',
    '字符串',
    '图片',
    '日期',
  ]);
  const restored = createSearchHistory({ storage });
  assert.deepEqual(restored.list(), history.list());
  restored.remove(' JSON   修复');
  assert.deepEqual(createSearchHistory({ storage }).list(), [
    'md',
    '字符串',
    '图片',
    '日期',
  ]);
  restored.clear();
  assert.equal(storage.store.getItem('tool-search-history'), null);
  assert.deepEqual(restored.list(), []);
});

test('invalid search data is ignored and queries are bounded', () => {
  for (const raw of ['not json', 'null', '{"key":1}'])
    assert.deepEqual(
      createSearchHistory({ storage: memoryStorage(raw) }).list(),
      [],
    );
  const long = 'a'.repeat(81);
  const raw = JSON.stringify([
    null,
    {},
    0,
    ' ',
    long,
    ' Json ',
    'ＪＳＯＮ',
    'a',
    'b',
    'c',
    'd',
    'e',
  ]);
  const history = createSearchHistory({ storage: memoryStorage(raw) });
  history.add(long);
  history.add('  ');
  assert.deepEqual(history.list(), ['Json', 'a', 'b', 'c', 'd']);
  history.add('a'.repeat(80));
  assert.equal(history.list()[0], 'a'.repeat(80));
});

test('unavailable storage does not interrupt in-memory history', () => {
  const fail = () => {
    throw Error('Storage unavailable');
  };
  for (const storage of [
    null,
    { key: 'test', store: { getItem: fail, setItem: fail, removeItem: fail } },
    { key: 'test', store: { ...memoryStorage().store, setItem: fail } },
  ]) {
    const history = createSearchHistory({ storage });
    history.add('JSON');
    history.add('PDF');
    history.remove('json');
    assert.deepEqual(history.list(), ['PDF']);
    history.clear();
    assert.deepEqual(history.list(), []);
  }
});

test('open tabs preserve each other’s searches and deletions', () => {
  const storage = memoryStorage();
  const first = createSearchHistory({ storage });
  const second = createSearchHistory({ storage });
  first.add('JSON');
  second.add('PDF');
  assert.deepEqual(first.list(), ['PDF', 'JSON']);
  first.remove('JSON');
  second.add('图片');
  assert.deepEqual(first.list(), ['图片', 'PDF']);
  first.clear();
  assert.deepEqual(second.list(), []);
});

test('document searches stay in their own page and clear independently of tools', () => {
  const tools = createSearchHistory({ storage: memoryStorage() });
  const documents = createSearchHistory({ storage: null, match: 'phrase' });
  tools.add('JSON');
  documents.add('设计文档');
  assert.deepEqual(documents.list(), ['设计文档']);
  assert.deepEqual(
    createSearchHistory({ storage: null, match: 'phrase' }).list(),
    [],
  );
  documents.clear();
  assert.deepEqual(documents.list(), []);
  assert.deepEqual(tools.list(), ['JSON']);
});

test('histories using the same storage only read and clear their own key', () => {
  const storage = memoryStorage('["JSON"]');
  const first = createSearchHistory({ storage });
  const second = createSearchHistory({
    storage: { ...storage, key: 'another-history' },
  });
  assert.deepEqual(first.list(), ['JSON']);
  assert.deepEqual(second.list(), []);
  second.add('图片');
  first.clear();
  assert.deepEqual(second.list(), ['图片']);
  assert.deepEqual(first.list(), []);
});

test('phrase history preserves exact spacing and width but ignores case', () => {
  const history = createSearchHistory({ storage: null, match: 'phrase' });
  for (const query of ['Git 命令', 'Git  命令', 'Ｇｉｔ 命令', '  git 命令  '])
    history.add(query);
  assert.deepEqual(history.list(), ['git 命令', 'Ｇｉｔ 命令', 'Git  命令']);
  history.remove('GIT  命令');
  assert.deepEqual(history.list(), ['git 命令', 'Ｇｉｔ 命令']);
});

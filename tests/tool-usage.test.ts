import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRecentTools, recordUsage } from '../src/tool-usage';

function withStorage(store: Partial<Storage>, run: () => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: store,
  });
  try {
    run();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}

test('last tool opened comes first regardless of past frequency', () => {
  const saved = new Map([['tool-usage-counts', '{"json":100}']]);
  withStorage(
    {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    },
    () => {
      assert.deepEqual(readRecentTools(), []);
      for (const id of [
        'json',
        'json',
        'encoding',
        'regex',
        'encoding',
        'invalid',
      ])
        recordUsage(id);
      assert.deepEqual(readRecentTools(), ['encoding', 'regex', 'json']);
      assert.equal(saved.get('tool-usage-counts'), '{"json":100}');
    },
  );
});

test('recent tools ignore duplicates, unknown ids and malformed records', () => {
  let raw = '["json", "unknown", "strings", "json", null, 7]';
  withStorage({ getItem: () => raw }, () => {
    assert.deepEqual(readRecentTools(), ['json', 'strings']);
    for (raw of ['invalid JSON', 'null', '{"json":2}'])
      assert.deepEqual(readRecentTools(), []);
  });
});

test('storage errors do not prevent opening tools', () => {
  const blocked = () => {
    throw new Error('Storage blocked');
  };
  withStorage({ getItem: blocked, setItem: blocked }, () => {
    assert.deepEqual(readRecentTools(), []);
    assert.doesNotThrow(() => recordUsage('json'));
  });
});

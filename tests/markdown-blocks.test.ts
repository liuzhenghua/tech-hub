import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeLayout, languageLabel } from '../src/components/markdown-blocks';

test('only short commands that leave room for the copy button use a single row', () => {
  assert.deepEqual(codeLayout(300, 256, true, false), {
    compact: true,
    scrollable: false,
  });
  assert.deepEqual(codeLayout(300, 257, true, false), {
    compact: false,
    scrollable: false,
  });
  assert.equal(codeLayout(300, 140, false, false).compact, false);
});

test('wrapping removes horizontal scrolling without moving the controls into the code', () => {
  assert.equal(codeLayout(300, 300, true, false).scrollable, false);
  assert.equal(codeLayout(300, 301, true, false).scrollable, true);
  assert.deepEqual(codeLayout(300, 1200, true, true), {
    compact: false,
    scrollable: false,
  });
  assert.deepEqual(codeLayout(1200, 300, true, true), {
    compact: false,
    scrollable: false,
  });
});

test('fenced code labels distinguish aliases, plain text and custom languages', () => {
  assert.equal(languageLabel('js'), 'JavaScript');
  assert.equal(languageLabel('ts'), 'TypeScript');
  assert.equal(languageLabel('bash'), 'Bash');
  assert.equal(languageLabel('sh'), 'Shell');
  assert.equal(languageLabel('html'), 'HTML');
  assert.equal(languageLabel('json'), 'JSON');
  assert.equal(languageLabel('text'), '纯文本');
  assert.equal(languageLabel('custom-log'), 'custom-log');
  assert.equal(languageLabel(''), '代码');
});

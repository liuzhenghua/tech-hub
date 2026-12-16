import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdownParser } from '../src/markdown-parser';
import { mathMarkdown } from '../src/math-markdown';

for (const [name, parser] of Object.entries({ markdownParser, mathMarkdown })) {
  const parse = (text: string) => parser.parse(text, { async: false });
  test(name + ' preserves Chinese and ASCII brackets in bold terms', () => {
    for (const term of ['测试桩（Stub）', '测试桩(Stub)']) {
      assert.equal(
        parse('可用**' + term + '**代替'),
        '<p>可用<strong>' + term + '</strong>代替</p>\n',
      );
    }
  });
  test(name + ' preserves code, escapes and non-Chinese boundaries', () => {
    const text = '可用**测试桩（Stub）**代替';
    assert.equal(parse('`' + text + '`'), '<p><code>' + text + '</code></p>\n');
    assert.ok(parse('```\n' + text + '\n```').includes(text));
    assert.doesNotMatch(parse('\\*\\*测试桩（Stub）**代替'), /<strong>/);
    assert.equal(parse('**term(s)**next'), '<p>**term(s)**next</p>\n');
  });
}

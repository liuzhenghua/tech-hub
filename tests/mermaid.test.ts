import assert from 'node:assert/strict';
import { test } from 'node:test';
import mermaid from 'mermaid';
import type { FlowDB } from 'mermaid/dist/diagrams/flowchart/flowDb.js';
import { diagramPalette as palette } from '../src/diagram-palette';
import { configureMermaid, flowchartSource } from '../src/mermaid';

configureMermaid(mermaid);

test('Mermaid colors directed entries, decisions and storage without changing edges', async () => {
  const source =
    'flowchart LR\n入口 --> 服务 --> 判断@{ shape: diamond } --> 存储@{ shape: cyl }';
  const styled = await flowchartSource(mermaid, source);
  assert.ok(styled.startsWith(source));
  assert.ok(styled.includes('style 入口 fill:' + palette.teal.fill));
  assert.ok(styled.includes('style 判断 fill:' + palette.amber.fill));
  assert.ok(styled.includes('style 存储 fill:' + palette.violet.fill));
  assert.doesNotMatch(styled, /style 服务/);
  const { db } = await mermaid.mermaidAPI.getDiagramFromText(styled);
  const edges = (db as FlowDB).getEdges();
  assert.deepEqual(
    edges.map(({ start, end }) => [start, end]),
    [
      ['入口', '服务'],
      ['服务', '判断'],
      ['判断', '存储'],
    ],
  );
});

test('Mermaid preserves authored themes and local styles', async () => {
  for (const source of [
    '---\nconfig:\n  theme: forest\n---\nflowchart LR\nA-->B',
    '%%{init: {"theme":"dark"}}%%\ngraph TD\nA-->B',
    'graph LR\nA-->B\nclassDef default fill:#abc',
    'graph LR\nA-->B\nclassDef special fill:#abc\nclass A special',
    'graph LR\nA-->B\nstyle A fill:#aaa',
    'flowchart LR\nA@{ shape: decision }-->B\nstyle A stroke:#abc',
  ])
    assert.equal(await flowchartSource(mermaid, source), source);
});

test('Mermaid does not invent a starting node for undirected edges, cycles or other diagrams', async () => {
  for (const source of [
    'flowchart LR\nA---B\nB<-->C\nC~~~D',
    'graph TD\nA-->B-->A',
    'sequenceDiagram\nA->>B: 测试',
  ])
    assert.equal(await flowchartSource(mermaid, source), source);
});

test('automatic styles cannot push a valid Mermaid chart past the configured size limit', async () => {
  const { maxTextSize, securityLevel } = mermaid.mermaidAPI.getSiteConfig();
  assert.equal(securityLevel, 'strict');
  const source = 'flowchart LR\nA-->B\n%% '.padEnd(maxTextSize! - 1, 'a');
  assert.equal(await flowchartSource(mermaid, source), source);
});

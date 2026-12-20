import assert from 'node:assert/strict';
import { test } from 'node:test';
import { D2, type Shape } from '@d2lang/d2';
import { compileD2 } from '../src/d2';
import { d2Defaults } from '../src/d2-theme';

const tables = `
  orders: {shape: sql-table; id: int; user_id: int}
  users: {shape: sql-table; id: int; name: string}
  orders.user_id -> users.id
`;

test('SQL links terminate at the referenced fields in the chosen direction', async (t) => {
  const engine = new D2();
  t.after(() => engine.dispose());
  for (const prefix of ['', 'direction: left', 'direction: right']) {
    const { diagram } = await compileD2(engine, prefix + tables);
    const [orders, users] = diagram.shapes;
    const { route } = diagram.connections[0];
    assert.equal(
      Math.sign(users.pos.x - orders.pos.x),
      prefix === 'direction: left' ? -1 : 1,
    );
    // Each table has one header and two fields of equal height.
    assert.equal(route[0].y, orders.pos.y + (5 * orders.height) / 6);
    assert.equal(route.at(-1)!.y, users.pos.y + users.height / 2);
  }
});

test('D2 retains native placement for constrained and specialized diagrams', async (t) => {
  const engine = new D2();
  t.after(() => engine.dispose());
  const geometry = ({ pos, width, height }: Shape) => [pos, width, height];
  for (const source of [
    'direction: down' + tables,
    'vars.d2-config.layout-engine: dagre' + tables,
    'grid-columns: 2; a -> b; c -> d',
    'box: "" {grid-rows: 2; grid-columns: 2; grid-gap: 10; 条件; 动作; 已确认; 发布}; box -> 日志',
    'a.near: top-left; b -> c',
    'a.top: 0; a.left: 50; b -> c',
    'flow: {shape: sequence-diagram; a -> b: hello}; flow -> c',
    'a -> b; layers: {next: {c -> d}}',
    'a: {shape: class; name: string}; a -> b',
    'a: {shape: sql-table; id: int}; a -> b',
  ]) {
    const { diagram } = await compileD2(engine, source);
    const native = await engine.compile(source + '\n' + d2Defaults);
    assert.deepEqual(
      diagram.shapes.map(geometry),
      native.diagram.shapes.map(geometry),
      source,
    );
  }
});

test('D2 decision cards retain dark headers, pill labels and Markdown body text', async (t) => {
  const engine = new D2();
  t.after(() => engine.dispose());
  const { diagram, renderOptions } = await compileD2(
    engine,
    `
    grid-columns: 1
    grid-gap: 10
    classes: {
      heading: {style: {fill: "#222927"; font-color: white}}
      badge: {height: 26; style: {fill: "#246849"; font-color: white; border-radius: 14}}
    }
    header: 开发环境 {class: heading}
    cell: "" {
      grid-columns: 1
      grid-gap: 8
      style.fill: "#EBF6EF"
      action: 自动发布 {class: badge}
      description: |md
        **部署**候选版本<br/>启动集成验证
      | {shape: text}
    }
  `,
  );
  const [header, cell, tag, body] = diagram.shapes;
  assert.equal(header.fill, '#222927');
  assert.equal(header.width, cell.width);
  assert.equal(cell.fill, '#EBF6EF');
  assert.equal(tag.fill, '#246849');
  assert.equal(tag.borderRadius, 14);
  assert.ok(tag.pos.y + tag.height <= body.pos.y);
  const svg = await engine.render(diagram, renderOptions);
  for (const label of [
    '开发环境',
    '自动发布',
    '部署',
    '候选版本',
    '启动集成验证',
  ])
    assert.ok(svg.includes(label));
});

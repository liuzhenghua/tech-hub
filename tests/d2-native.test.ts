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

const geometry = ({ pos, width, height }: Shape) => [pos, width, height];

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

const layers = `
  grid-columns: 1
  vertical-gap: 50
  classes: {
    row: {grid-rows: 1; grid-gap: 14; horizontal-gap: 24}
    step: {shape: circle; width: 32; height: 32; style.fill: "#B4512D"}
    cell: {width: 128; height: 68}
  }
  app: "" {
    class: row
    title: "" {grid-columns: 1; grid-gap: 4; index: 1 {class: step}; name: 业务请求 {shape: text}}
    client: 客户端 {class: cell}
    api: 问答 API {class: cell; width: 432}
  }
  collect: "" {
    class: row
    title: "" {grid-columns: 1; grid-gap: 4; index: 2 {class: step}; name: 采集数据 {shape: text}}
    diag: 诊断 {class: cell}
    logs: 日志 {class: cell}
    traces: 链路 {class: cell}
    metrics: 指标 {class: cell}
  }
  app.client -> app.api
  app.client -> collect.diag: 授权上传
  app.api -> collect.logs: 结构化日志 {style.stroke-dash: 4}
  app.api -> collect.traces: Span
  app.api -> collect.metrics: 业务指标
`;

test('a spanning grid cell feeds each column vertically without moving the rows', async (t) => {
  const engine = new D2();
  t.after(() => engine.dispose());
  const { diagram, renderOptions } = await compileD2(engine, layers);
  const { diagram: native } = await engine.compile(layers + d2Defaults);
  assert.deepEqual(diagram.shapes.map(geometry), native.shapes.map(geometry));
  const shapes = new Map(diagram.shapes.map((shape) => [shape.id, shape]));
  assert.equal(shapes.get('app.title.index')!.fill, '#B4512D');
  const api = shapes.get('app.api')!;
  const svg = await engine.render(diagram, renderOptions);
  const [request, upload, ...branches] = diagram.connections;
  assert.deepEqual(request.route, native.connections[0].route);
  assert.deepEqual(upload.route, native.connections[1].route);
  assert.equal(branches[0].strokeDash, 4);
  assert.deepEqual(
    branches.map((edge) => edge.label),
    ['结构化日志', 'Span', '业务指标'],
  );
  for (const edge of branches) {
    const target = shapes.get(edge.dst)!;
    const x = target.pos.x + target.width / 2;
    assert.deepEqual(edge.route, [
      { x, y: api.pos.y + api.height },
      { x, y: target.pos.y },
    ]);
    assert.ok(svg.includes(edge.label));
  }
});

test('grid branches keep native routes for tight spacing, conflicts and explicit layouts', async (t) => {
  const engine = new D2();
  t.after(() => engine.dispose());
  for (const source of [
    layers.replace('width: 432', 'width: 200'),
    layers.replace('vertical-gap: 50', 'vertical-gap: 18'),
    layers.replace('结构化日志', '过长的结构化日志标签'),
    layers.replace(
      'collect: "" {',
      'collect: 采集数据 {label.near: top-center',
    ),
    layers + 'app.client -> collect.logs',
    layers + 'app.api -> collect.logs',
    layers + 'collect.diag -> app.api',
    'vars.d2-config.layout-engine: dagre' + layers,
  ]) {
    const { diagram } = await compileD2(engine, source);
    const { diagram: native } = await engine.compile(
      source + '\n' + d2Defaults,
    );
    assert.deepEqual(
      diagram.connections.map((edge) => edge.route),
      native.connections.map((edge) => edge.route),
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

import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { D2 } from '@d2lang/d2';
import { compileD2 } from '../src/d2';
import { diagramPalette as palette } from '../src/diagram-palette';

function createEngine(t: TestContext) {
  const engine = new D2();
  t.after(() => engine.dispose());
  return engine;
}

test('Chinese D2 diagrams embed distinct entry, component, decision and storage colors', async (t) => {
  const engine = createEngine(t);
  const { diagram, renderOptions } = await compileD2(
    engine,
    `
    服务 <- 入口: 请求
    服务 -> 判断 -> 数据库
    判断.shape: diamond
    数据库.shape: cylinder
  `,
  );
  const svg = await engine.render(diagram, renderOptions);
  for (const [name, tone] of [
    ['入口', palette.teal],
    ['服务', palette.blue],
    ['判断', palette.amber],
    ['数据库', palette.violet],
  ] as const) {
    const node = diagram.shapes.find((s) => s.id === name)!;
    assert.equal(node.fill, tone.fill);
    assert.equal(node.stroke, tone.stroke);
    assert.ok(svg.includes(`fill="${tone.text}"`));
  }
  assert.ok(svg.includes(`stroke="${palette.line}"`));
  assert.ok(svg.includes('请求'));
});

test('D2 respects direct and class styles, including zero widths and radii', async (t) => {
  const { diagram } = await compileD2(
    createEngine(t),
    `
    classes.special.style: { fill: "#FFCCCC"; stroke-width: 0; font-size: 18 }
    api.class: special
    db.style: { stroke: orange; border-radius: 0 }
    api -> db: 查询 { style: { stroke-width: 3; italic: true; font-color: purple } }
  `,
  );
  const [api, db] = diagram.shapes;
  assert.equal(api.fill, '#FFCCCC');
  assert.equal(api.strokeWidth, 0);
  assert.ok('fontSize' in api && api.fontSize === 18);
  assert.equal(db.stroke, 'orange');
  assert.equal(db.borderRadius, 0);
  const [edge] = diagram.connections;
  assert.equal(edge.strokeWidth, 3);
  assert.equal(edge.italic, true);
  assert.equal(edge.color, 'purple');
});

test('explicit D2 themes and palette overrides keep their own color slots', async (t) => {
  const engine = createEngine(t);
  for (const setting of [
    'vars: { d2-config: { theme: 0 } }',
    'vars.d2-config.theme: 1',
    'vars.d2-config.theme-overrides.B6: "#B3FFDC"',
  ]) {
    const source = setting + '\na -> b';
    const authored = await engine.compile(source);
    const result = await compileD2(engine, source);
    assert.equal(result.renderOptions.themeID, authored.renderOptions.themeID);
    assert.deepEqual(
      result.renderOptions.themeOverrides,
      authored.renderOptions.themeOverrides,
    );
    assert.equal(
      result.diagram.shapes[0].fill,
      authored.diagram.shapes[0].fill,
    );
  }
});

test('simple layer stacks honor authored spacing and canvas padding', async (t) => {
  const { diagram, renderOptions } = await compileD2(
    createEngine(t),
    `
    vars.d2-config.pad: 28
    vertical-gap: 60
    接入层: { 网页端; 移动端 }
    服务层: { 网关 }
    接入层.网页端 -> 服务层.网关
  `,
  );
  const [top, bottom] = diagram.shapes.filter((s) => s.level === 1);
  assert.equal(top.width, bottom.width);
  assert.equal(bottom.pos.y - top.pos.y - top.height, 60);
  assert.equal(renderOptions.pad, 28);
});

test('nested layers leave room for cylinder labels and route around sibling nodes', async (t) => {
  const { diagram } = await compileD2(
    createEngine(t),
    `
    presentation: 接入层 { client: 浏览器; mobile: 移动应用 }
    services: 应用层 { gateway: API 网关; jobs: 任务队列 }
    data: 数据层 { db: 数据库 {shape: cylinder}; cache: Redis }
    presentation.client -> services.gateway
    presentation.mobile -> services.gateway
    services.gateway -> data.db
    services.jobs -> data.cache
    services.gateway -> services.jobs
  `,
  );
  const layers = diagram.shapes.filter((s) => s.level === 1);
  assert.ok(layers.every((s) => s.fill === palette.neutral.fill));
  assert.equal(new Set(layers.map((s) => s.width)).size, 1);
  const jobs = diagram.shapes.find((s) => s.id === 'services.jobs')!;
  const db = diagram.shapes.find((s) => s.id === 'data.db')!;
  assert.ok('labelHeight' in db && db.height >= db.labelHeight + 72);
  const { route } = diagram.connections.find((e) => e.dst === db.id)!;
  for (const [i, end] of route.slice(1).entries()) {
    const start = route[i];
    assert.ok(
      Math.max(start.y, end.y) <= jobs.pos.y ||
        Math.min(start.y, end.y) >= jobs.pos.y + jobs.height ||
        Math.max(start.x, end.x) <= jobs.pos.x ||
        Math.min(start.x, end.x) >= jobs.pos.x + jobs.width,
    );
  }
});

test('both branch labels clear their bends even with a rounded cylinder port', async (t) => {
  const { diagram } = await compileD2(
    createEngine(t),
    `
    direction: right
    service: 业务服务
    cache: 缓存
    db: 持久化存储 {shape: cylinder}
    service -> db: 写入
    service -> cache: 查询
  `,
  );
  const [write, read] = diagram.connections;
  assert.equal(write.labelPosition, 'UNLOCKED_TOP');
  assert.equal(read.labelPosition, 'UNLOCKED_TOP');
  assert.ok(Math.abs(write.labelPercentage - read.labelPercentage) < 0.01);
});

test('independent vertical flows stay side by side with aligned nodes and authored gaps', async (t) => {
  const { diagram } = await compileD2(
    createEngine(t),
    `
    direction: right
    horizontal-gap: 44
    first: {direction: down; a: 请求处理; b: 输入校验; a -> b}
    second: {direction: down; a: 请求处理; b: 本地校验; c: 返回结果; a -> b -> c}
    third: {direction: down; a: 数据扫描; b: 存储数据; a -> b}
  `,
  );
  const columns = diagram.shapes.filter((s) => s.level === 1);
  assert.equal(columns.length, 3);
  for (const [i, col] of columns.entries()) {
    assert.equal(col.pos.y, columns[0].pos.y);
    if (i > 0)
      assert.equal(col.pos.x - columns[i - 1].pos.x - columns[i - 1].width, 44);
    const children = diagram.shapes.filter((s) =>
      s.id.startsWith(col.id + '.'),
    );
    assert.equal(new Set(children.map((s) => s.width)).size, 1);
    assert.ok(
      children
        .slice(1)
        .every((s, j) => s.pos.y >= children[j].pos.y + children[j].height),
    );
  }
});

test('unlinked modules wrap in declaration order, linked or sized children keep their layout', async (t) => {
  const engine = createEngine(t);
  const modules =
    '服务: { 用户管理; 订单服务; 支付结算; 商品目录; 搜索服务; 库存管理; 配送跟踪; 运营报表; 消息通知 }';
  const { diagram } = await compileD2(
    engine,
    modules + '\n数据: { 主数据库; 分布式缓存 }\n服务 -> 数据',
  );
  const cards = diagram.shapes.filter((s) => s.id.startsWith('服务.'));
  assert.equal(cards.length, 9);
  assert.equal(new Set(cards.map((s) => s.pos.y)).size, 3);
  assert.equal(new Set(cards.map((s) => s.pos.x)).size, 3);
  assert.ok(cards[0].pos.x < cards[1].pos.x && cards[2].pos.y < cards[3].pos.y);
  assert.ok(diagram.shapes[0].width < 500);
  const linked = await compileD2(
    engine,
    modules + '\n服务.用户管理.width: 205\n服务.用户管理 -> 服务.订单服务',
  );
  assert.equal(
    linked.diagram.shapes.find((s) => s.id === '服务.用户管理')?.width,
    205,
  );
  assert.equal(linked.diagram.connections[0].dst, '服务.订单服务');
});

test('group titles clear incoming half-pixel ports and outbound labels clear the last child', async (t) => {
  const engine = createEngine(t);
  const { diagram, renderOptions } = await compileD2(
    engine,
    `
    direction: down
    group: 服务管理 { a: 访问; b: 测试; a -> b }
    user -> group.a
    group.a -> disk: 按需读取
    group.b -> user: 获取日志
  `,
  );
  const box = diagram.shapes.find((s) => s.id === 'group')!;
  const entry = diagram.connections
    .find((e) => e.dst === 'group.a')!
    .route.at(-1)!;
  assert.ok('labelWidth' in box && box.pos.x + box.labelWidth + 12 <= entry.x);
  assert.ok(Number.isInteger(box.width));
  const exit = diagram.connections.find((e) => e.dst === 'disk')!;
  assert.equal(exit.labelPosition, 'UNLOCKED_MIDDLE');
  const length = exit.route
    .slice(1)
    .reduce(
      (n, p, i) => n + Math.hypot(p.x - exit.route[i].x, p.y - exit.route[i].y),
      0,
    );
  const y = exit.route.at(-1)!.y - length * (1 - exit.labelPercentage);
  assert.ok(y - exit.labelHeight / 2 > box.pos.y + box.height);
  assert.ok(y + exit.labelHeight / 2 < exit.route.at(-1)!.y);
  assert.match(await engine.render(diagram, renderOptions), /服务管理/);
});

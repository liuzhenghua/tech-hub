import type { Attributes, CompileResponse, Shape } from '@d2lang/d2';

const simpleId = /^[\p{L}_][\p{L}\p{N}_-]*$/u;

export function shapeAttributes({ diagram, graph }: CompileResponse) {
  const result = new Map<string, Attributes>();
  for (const { id, pos } of diagram.shapes) {
    if (!id.split('.').every((part) => simpleId.test(part))) continue;
    const name = id.slice(id.lastIndexOf('.') + 1);
    // D2 exposes only the local ID here. Positions disambiguate repeated names.
    const object = graph.objects?.find(
      (item) =>
        item?.id === name &&
        item.box?.TopLeft?.x === pos.x &&
        item.box.TopLeft.y === pos.y,
    );
    if (object) result.set(id, object.attributes);
  }
  return result;
}

function groupLayout(
  { diagram, graph }: CompileResponse,
  groups: Set<string>,
  attributes: Map<string, Attributes>,
) {
  const root = graph.root?.attributes;
  const direction = root?.direction?.value;
  const top = diagram.shapes.filter((s) => s.level === 1);
  if (
    top.length < 2 ||
    top.some(
      ({ id, type }) =>
        type !== 'rectangle' ||
        !groups.has(id) ||
        !attributes.has(id) ||
        attributes.get(id)?.width ||
        attributes.get(id)?.height,
    )
  )
    return '';
  const transitions = diagram.connections.map(({ src, dst }) => [
    src.split('.')[0],
    dst.split('.')[0],
  ]);
  const independent = transitions.every(([from, to]) => from === to);
  // A grid isolates each lane so its own direction survives the parent layout.
  if (
    direction === 'right' &&
    independent &&
    top.every(({ id }) => attributes.get(id)?.direction?.value === 'down')
  ) {
    return root?.gridGap || root?.horizontalGap
      ? 'grid-rows: 1'
      : 'grid-rows: 1\nhorizontal-gap: 20';
  }
  if (direction && direction !== 'down') return '';
  // Grid edges are straight. Parallel, internal and return routes need ELK.
  const chain =
    transitions.length === top.length - 1 &&
    top
      .slice(1)
      .every(({ id }, i) =>
        transitions.some(([from, to]) => from === top[i].id && to === id),
      );
  if (!chain && !(independent && direction === 'down')) return '';
  const grid = ['grid-columns: 1'];
  if (!root?.gridGap && !root?.verticalGap) grid.push('vertical-gap: 28');
  if (independent) {
    for (const { id } of top) {
      if (!attributes.get(id)?.direction?.value)
        grid.push(`${id}.direction: right`);
    }
  }
  return grid.join('\n');
}

function columnWidth(peers: Shape[], vertical: boolean) {
  if (peers.length < 2 || peers.some((s) => s.type !== 'rectangle')) return;
  const centers = peers.map((s) => s.pos.x + s.width / 2);
  if (!vertical && Math.max(...centers) - Math.min(...centers) > 2) return;
  const widths = peers.map((s) => ('labelWidth' in s ? s.labelWidth + 28 : 0));
  // Equalize similar peers without stretching a short label to match an outlier.
  if (Math.max(...widths) <= Math.min(...widths) * 1.5)
    return Math.max(...widths);
}

// A collection of unconnected items has no flow direction to preserve.
// Grid mode would bypass normal edge routing, so exclude linked children.
function tileGroup(
  id: string,
  attrs: Attributes,
  { diagram }: CompileResponse,
  attributes: Map<string, Attributes>,
) {
  if (
    attrs.direction?.value ||
    attrs.width ||
    attrs.height ||
    attrs.gridRows ||
    attrs.gridColumns ||
    attrs.gridGap ||
    attrs.verticalGap ||
    attrs.horizontalGap
  )
    return [];
  const prefix = id + '.';
  const items = diagram.shapes.filter((s) => s.id.startsWith(prefix));
  if (
    items.length < 6 ||
    items.some(
      (s) =>
        s.type !== 'rectangle' ||
        s.id.slice(prefix.length).includes('.') ||
        !attributes.has(s.id) ||
        attributes.get(s.id)?.width ||
        attributes.get(s.id)?.height,
    )
  )
    return [];
  if (
    diagram.connections.some(
      ({ src, dst }) => src.startsWith(prefix) || dst.startsWith(prefix),
    )
  )
    return [];
  const columns = Math.ceil(Math.sqrt(items.length));
  const rows = Math.ceil(items.length / columns);
  return [
    `${id}.grid-rows: ${rows}`,
    `${id}.grid-columns: ${columns}`,
    `${id}.grid-gap: 16`,
  ];
}

function leafSize(shape: Shape, attrs: Attributes, width?: number) {
  const { type, id } = shape;
  if (attrs.icon || attrs.language || attrs.labelPosition) return [];
  if (type !== 'rectangle' && type !== 'cylinder') return [];
  const styles = [];
  const label = attrs.labelDimensions;
  // The cylinder's top ellipse needs extra clearance above the label.
  const height =
    type === 'cylinder' ? label.height + 76 : Math.max(46, label.height + 20);
  if (!attrs.height && height < shape.height)
    styles.push(`${id}.height: ${height}`);
  if (!attrs.width && type === 'rectangle' && label.width > 0) {
    const target = Math.max(68, width ?? label.width + 28);
    if (target < shape.width || width) styles.push(`${id}.width: ${target}`);
  }
  return styles;
}

export function planLayout(compiled: CompileResponse, groups: Set<string>) {
  const attributes = shapeAttributes(compiled);
  const grid = groupLayout(compiled, groups, attributes);
  const styles: string[] = [];
  const columns = new Map<string, Shape[]>();
  const headers = new Set<string>();
  for (const shape of compiled.diagram.shapes) {
    const { id } = shape;
    const attrs = attributes.get(id);
    if (!attrs) continue;
    if (groups.has(id)) {
      if (!attrs.labelPosition && shape.type === 'rectangle') {
        styles.push(`${id}.label.near: top-left`);
        headers.add(id);
        styles.push(...tileGroup(id, attrs, compiled, attributes));
      }
      continue;
    }
    const parent = id.slice(0, Math.max(0, id.lastIndexOf('.')));
    if (!columns.has(parent)) columns.set(parent, []);
    columns.get(parent)!.push(shape);
  }
  for (const [parent, peers] of columns) {
    const vertical =
      !!grid && attributes.get(parent)?.direction?.value === 'down';
    const width = parent ? columnWidth(peers, vertical) : undefined;
    for (const shape of peers)
      styles.push(...leafSize(shape, attributes.get(shape.id)!, width));
  }
  return { grid, styles, headers };
}

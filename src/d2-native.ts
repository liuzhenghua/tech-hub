import type {
  CompileResponse,
  Connection,
  Diagram,
  GraphObject,
  Shape,
} from '@d2lang/d2';
import { shapeAttributes } from './d2-layout';

function hasGrid(object?: GraphObject) {
  const attrs = object?.attributes;
  return attrs?.gridRows != null || attrs?.gridColumns != null;
}

function needsNativePosition(object?: GraphObject) {
  const attrs = object?.attributes;
  return (
    attrs?.top != null ||
    attrs?.left != null ||
    attrs?.near_key != null ||
    // A nested sequence is compiled into ordinary rectangles and lifelines.
    /^sequence[-_]diagram$/.test(attrs?.shape.value ?? '')
  );
}

export function nativeLayout({ diagram, graph }: CompileResponse) {
  const root = graph.root?.attributes;
  if (
    diagram.config?.layoutEngine ||
    diagram.layers?.length ||
    diagram.scenarios?.length ||
    diagram.steps?.length ||
    needsNativePosition(graph.root) ||
    graph.objects?.some(needsNativePosition)
  )
    return 'authored';

  // Keep every authored grid cell in place. A stack of rows can still
  // align straight connections to the columns below a spanning cell.
  const direction = root?.direction.value;
  if (root?.gridColumns?.value === '1' && (!direction || direction === 'down'))
    return 'stacked-grid';
  if (hasGrid(graph.root) || graph.objects?.some(hasGrid)) return 'authored';

  // ELK can connect individual SQL fields at the sides of tables.
  if (
    (!direction || direction === 'left' || direction === 'right') &&
    diagram.shapes.every(({ type }) => type === 'sql-table') &&
    graph.edges?.some(
      (edge) =>
        edge?.srcTableColumnIndex != null || edge?.dstTableColumnIndex != null,
    )
  )
    return 'fields';
  if (
    diagram.shapes.some(({ type }) => type === 'sql-table' || type === 'class')
  )
    return 'authored';
}

// A vertical arrow and its label must fit in the target column without
// changing a hand-placed label or moving a port around a rounded corner.
function columnRoute(
  source: Shape,
  target: Shape,
  edge: Connection,
  gap: number,
) {
  const [start, end] = edge.route;
  const x = target.pos.x + target.width / 2;
  const inset = Math.max(10, source.borderRadius + 3);
  if (
    source.type !== 'rectangle' ||
    target.type !== 'rectangle' ||
    edge.route.length !== 2 ||
    edge.isCurve ||
    !start ||
    !end ||
    edge.srcArrow !== 'none' ||
    edge.dstArrow === 'none' ||
    edge.srcLabel ||
    edge.dstLabel ||
    edge.icon ||
    (edge.label && edge.labelPosition !== 'INSIDE_MIDDLE_CENTER') ||
    edge.labelHeight + 12 > gap ||
    edge.labelWidth + 12 > target.width ||
    start.y !== source.pos.y + source.height ||
    end.y !== target.pos.y ||
    x < source.pos.x + inset ||
    x > source.pos.x + source.width - inset
  )
    return;
  return [
    { x, y: start.y },
    { x, y: end.y },
  ];
}

function clearsHeading(row: Shape, x: number) {
  if (!('label' in row) || !row.label) return true;
  return (
    row.labelPosition === 'INSIDE_TOP_LEFT' &&
    x > row.pos.x + row.labelWidth + 24
  );
}

function alignColumns(
  diagram: Diagram,
  upper: Shape,
  lower: Shape,
  cells: Shape[],
) {
  const gap = lower.pos.y - upper.pos.y - upper.height;
  const targets = new Map(
    cells.filter((s) => s.id.startsWith(lower.id + '.')).map((s) => [s.id, s]),
  );
  for (const source of cells.filter((s) => s.id.startsWith(upper.id + '.'))) {
    const branches = diagram.connections.filter(
      (edge) => edge.src === source.id && targets.has(edge.dst),
    );
    if (
      branches.length < 2 ||
      new Set(branches.map((edge) => edge.dst)).size !== branches.length
    )
      continue;
    const others = diagram.connections.filter(
      (edge) => !branches.includes(edge),
    );
    const routes = branches.map((edge) => {
      const route = columnRoute(source, targets.get(edge.dst)!, edge, gap);
      if (!route) return;
      const [{ x, y: top }, { y: bottom }] = route;
      if (!clearsHeading(upper, x) || !clearsHeading(lower, x)) return;
      // Skip shared destinations and any route crossing the proposed label area.
      if (
        others.some(
          (other) =>
            other.dst === edge.dst ||
            crossesColumn(other, x, top, bottom, edge.labelWidth),
        )
      )
        return;
      return route;
    });
    // Keep the native fan intact if even one branch needs its original ports.
    if (routes.every((route) => route !== undefined))
      branches.forEach((edge, i) => {
        edge.route = routes[i];
      });
  }
}

function crossesColumn(
  edge: Connection,
  x: number,
  top: number,
  bottom: number,
  width: number,
) {
  const clearance = (width + edge.labelWidth) / 2 + 6;
  return !(
    edge.route.every((p) => p?.y <= top) ||
    edge.route.every((p) => p?.y >= bottom) ||
    edge.route.every((p) => p?.x < x - clearance) ||
    edge.route.every((p) => p?.x > x + clearance)
  );
}

export function alignGridBranches(
  compiled: CompileResponse,
  containers: Set<string>,
) {
  const { diagram } = compiled;
  if (diagram.connections.length < 2) return;
  const rows = diagram.shapes
    .filter((s) => s.level === 1)
    .sort((a, b) => a.pos.y - b.pos.y);
  const cells = diagram.shapes.filter(
    (s) => s.level === 2 && !containers.has(s.id),
  );
  const attributes = shapeAttributes(compiled);
  for (const [i, lower] of rows.entries()) {
    const upper = rows[i - 1];
    if (
      upper &&
      attributes.get(upper.id)?.gridRows?.value === '1' &&
      attributes.get(lower.id)?.gridRows?.value === '1'
    )
      alignColumns(diagram, upper, lower, cells);
  }
}

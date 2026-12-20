type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
type Point = { x: number; y: number };

function region(a: Point, b: Point): Box {
  return {
    left: Math.min(a.x, b.x),
    right: Math.max(a.x, b.x),
    top: Math.min(a.y, b.y),
    bottom: Math.max(a.y, b.y),
  };
}

function overlaps(a: Box, b: Box) {
  const gap = 3;
  return (
    a.right >= b.left - gap &&
    a.left <= b.right + gap &&
    a.bottom >= b.top - gap &&
    a.top <= b.bottom + gap
  );
}

function corners(d: string) {
  return Array.from(d.matchAll(/[MLQ](-?[\d.]+),(-?[\d.]+)/g), ([, x, y]) => ({
    x: Number(x),
    y: Number(y),
  }));
}

// Mermaid rounds each elbow with a quadratic curve. Its control point is
// the original corner, while the final L already accounts for the arrowhead.
function shortBend(d: string) {
  if (!d.startsWith('M') || d.replace(/[-\d.,\s]/g, '') !== 'MLQLQL') return;
  const points = corners(d);
  if (points.length !== 6) return;
  const [{ x, y }, , { x: ax, y: ay }, , { x: bx, y: by }, { x: u, y: v }] =
    points;
  const vertical = x === ax && ay === by && bx === u;
  const horizontal = y === ay && ax === bx && by === v;
  if (!vertical && !horizontal) return;
  const offset = Math.abs(vertical ? u - x : v - y);
  const lead = vertical ? ay - y : ax - x;
  const tail = vertical ? v - by : u - bx;
  // Limit corrections to a small step near the source, well before the label.
  if (!(offset > 0 && offset <= 12 && Math.abs(lead) <= 24)) return;
  if (lead === 0 || !(tail / lead >= 2)) return;
  return { x, y, u, v, bx, by, vertical, forward: lead > 0 };
}

// Both ports must be on the same flat side, clear of the 9-unit corner radius.
function fitsSide(a: number, b: number, lo: number, hi: number) {
  return Math.min(a, b) >= lo + 10 && Math.max(a, b) <= hi - 10;
}

export function straightenBranch(d: string, nodes: Box[], obstacles: Box[]) {
  const bend = shortBend(d);
  if (!bend) return d;
  const { x, y, bx, by, u, v, vertical, forward } = bend;
  const source = nodes.find(({ left, right, top, bottom }) =>
    vertical
      ? Math.abs(y - (forward ? bottom : top)) < 0.5 &&
        fitsSide(x, u, left, right)
      : Math.abs(x - (forward ? right : left)) < 0.5 &&
        fitsSide(y, v, top, bottom),
  );
  if (!source) return d;
  // Only the short section between the node and the second bend changes.
  const changed = region({ x, y }, { x: bx, y: by });
  const blocks = (box: Box) => box !== source && overlaps(box, changed);
  if (nodes.some(blocks) || obstacles.some(blocks)) return d;
  return vertical ? `M${u},${y}L${u},${v}` : `M${x},${v}L${u},${v}`;
}

// A long branch may descend past several rows before taking a short step
// into the target. Keep the arrow in its slot and align the run above it.
function mergeStep(d: string) {
  const commands = d.replace(/[-\d.,\s]/g, '');
  if (!/^MLQLQL+QLQL$/.test(commands)) return;
  const points = corners(d);
  if (points.length !== commands.length) return;
  const [start, , first, before, run] = points;
  const [bend, , port, end] = points.slice(-4);
  const dx = end.x - run.x;
  const tail = end.y - port.y;
  if (
    !dx ||
    Math.abs(dx) > 16 ||
    tail <= 0 ||
    tail > 40 ||
    bend.y - run.y < 2 * tail
  )
    return;
  if (
    start.x !== first.x ||
    first.y !== run.y ||
    bend.y !== port.y ||
    port.x !== end.x
  )
    return;
  if (
    points
      .slice(5, -3)
      .some((p) => p.x !== run.x || p.y < run.y || p.y > bend.y)
  )
    return;
  const radius = Math.abs(before.x - run.x);
  if (
    Math.sign(first.x - run.x) !== Math.sign(first.x - end.x) ||
    Math.abs(first.x - end.x) < 2 * radius
  )
    return;
  const prefix = d.slice(0, d.indexOf('L', d.indexOf('Q')));
  const path =
    prefix +
    `L${before.x + dx},${run.y}Q${end.x},${run.y} ${end.x},${run.y + radius}L${end.x},${end.y}`;
  return {
    path,
    dx,
    run,
    changed: region(run, { x: end.x, y: port.y + radius }),
  };
}

export function planMerge(d: string, label: Box) {
  const step = mergeStep(d);
  if (!step) return;
  const { dx, run, changed, path } = step;
  if (
    Math.abs((label.left + label.right) / 2 - run.x) > 0.5 ||
    label.top <= run.y ||
    label.bottom >= changed.bottom
  )
    return;
  const moved = { ...label, left: label.left + dx, right: label.right + dx };
  const blockedBy = (box: Box) =>
    overlaps(box, changed) || overlaps(box, moved);
  return { path, dx, blockedBy };
}

// ELK places nodes and labels with a single translation in the path's coordinate space.
function bounds(element: SVGGraphicsElement) {
  const box = element.getBBox();
  const transforms = element.transform.baseVal;
  const matrix = transforms.numberOfItems ? transforms.getItem(0).matrix : null;
  const left = box.x + (matrix?.e ?? 0);
  const top = box.y + (matrix?.f ?? 0);
  return { left, top, right: left + box.width, bottom: top + box.height };
}

// A neighboring branch's overall bounding box can contain the entire run.
// Check each straight section instead. Treat unfamiliar curves as one obstacle.
function segments(edge: SVGPathElement) {
  const d = edge.getAttribute('d') ?? '';
  if (!/^M[\d.,\sLQ-]+$/.test(d)) return [bounds(edge)];
  const points = corners(d);
  if (points.length < 2) return [bounds(edge)];
  return points.slice(1).map((p, i) => region(points[i], p));
}

function alignMerges(
  candidates: SVGPathElement[],
  paths: SVGPathElement[],
  labels: SVGGElement[],
  nodes: Box[],
) {
  const byId = new Map(
    labels.map((group) => [
      group.querySelector('.label')?.getAttribute('data-id'),
      group,
    ]),
  );
  for (const edge of candidates) {
    const label = edge.dataset.id && byId.get(edge.dataset.id);
    if (!label || label.transform.baseVal.numberOfItems !== 1) continue;
    const position = label.transform.baseVal.getItem(0);
    if (position.type !== SVGTransform.SVG_TRANSFORM_TRANSLATE) continue;
    const result = planMerge(edge.getAttribute('d')!, bounds(label));
    if (!result || nodes.some(result.blockedBy)) continue;
    // Recheck against earlier moves before committing the label and path together.
    if (
      labels.some((other) => other !== label && result.blockedBy(bounds(other)))
    )
      continue;
    if (
      paths.some(
        (other) => other !== edge && segments(other).some(result.blockedBy),
      )
    )
      continue;
    position.setTranslate(position.matrix.e + result.dx, position.matrix.f);
    edge.setAttribute('d', result.path);
  }
}

export function alignFlowchartBranches(node: HTMLElement) {
  const source = node.dataset.source ?? '';
  if (
    !/^\s*(flowchart|graph)\b/.test(source) ||
    /%%\{|\blinkStyle\b|\bcurve\s*:/.test(source)
  )
    return;
  const paths = [
    ...node.querySelectorAll<SVGPathElement>('path.flowchart-link'),
  ];
  const candidates = paths.filter(
    (path) =>
      path.matches('[data-look="classic"][marker-end]:not([marker-start])') &&
      path.getAttribute('d')?.includes('Q'),
  );
  if (!candidates.length) return;
  const nodes = [
    ...node.querySelectorAll<SVGGElement>('g.node:has(> rect.basic)'),
  ].map(bounds);
  const others = [
    ...node.querySelectorAll<SVGGElement>('g.node:not(:has(> rect.basic))'),
  ].map(bounds);
  const labels = [...node.querySelectorAll<SVGGElement>('g.edgeLabel')];
  const obstacles = others.concat(labels.map(bounds));
  const edges = paths.map(bounds);
  for (const path of candidates) {
    const d = path.getAttribute('d')!;
    const result = straightenBranch(
      d,
      nodes,
      obstacles.concat(edges.filter((_, i) => paths[i] !== path)),
    );
    if (result !== d) path.setAttribute('d', result);
  }
  alignMerges(candidates, paths, labels, nodes.concat(others));
}

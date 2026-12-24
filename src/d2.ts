import { alignGridBranches, nativeLayout } from './d2-native';
import { planLayout } from './d2-layout';
import { encodeBytes } from './tools/shared/bytes';
import { applyD2Palette, d2Defaults } from './d2-theme';
import type {
  CompileOptions,
  CompileResponse,
  D2,
  Diagram,
  Shape,
} from '@d2lang/d2';

const renderOptions = {
  scale: 1,
  animateInterval: 0,
} satisfies CompileOptions;

const compactSpacing = [
  'vars.d2-config.data.elk-nodeNode: 18',
  'vars.d2-config.data.elk-nodeNodeBetweenLayers: 30',
  'vars.d2-config.data.elk-edgeNodeBetweenLayers: 16',
  'vars.d2-config.data.elk-edgeEdgeBetweenLayers: 16',
  'vars.d2-config.data.elk-padding: "[top=38,left=20,bottom=18,right=20]"',
].join('\n');

// ELK routes through the container boundary without reserving its title.
// Widen only the empty margin, leaving ports and content in place.
function headerLeft(box: Shape, diagram: Diagram, headers: Set<string>) {
  if (!headers.has(box.id) || !('labelWidth' in box)) return box.pos.x;
  let left = box.pos.x;
  for (const { route } of diagram.connections) {
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1],
        b = route[i];
      if (
        !a ||
        !b ||
        Math.abs(a.x - b.x) > 1 ||
        a.x < box.pos.x ||
        a.x > box.pos.x + box.width
      )
        continue;
      if (Math.min(a.y, b.y) < box.pos.y && Math.max(a.y, b.y) > box.pos.y)
        // ELK ports may fall on half pixels, but D2 shape widths are integers.
        left = Math.min(left, Math.floor(a.x - box.labelWidth - 16));
    }
  }
  return left;
}

function alignStackedContainers(
  { diagram, graph }: CompileResponse,
  headers: Set<string>,
) {
  const topLevel = diagram.shapes.filter(({ id }) => !id.includes('.'));
  const containers = topLevel.filter(
    ({ id, type }) =>
      type === 'rectangle' &&
      diagram.shapes.some((shape) => shape.id.startsWith(id + '.')),
  );
  if (!containers.length) return;
  const ids = new Set(containers.map(({ id }) => id));
  if (diagram.connections.some(({ src, dst }) => ids.has(src) || ids.has(dst)))
    return;
  if (
    graph.objects.some(
      (object) => object && ids.has(object.id) && object.attributes.width,
    )
  )
    return;

  // Keep the routed edges and children in place. Only align vertically disjoint boxes.
  const ordered = containers.toSorted((a, b) => a.pos.y - b.pos.y);
  if (
    ordered
      .slice(1)
      .some((box, i) => ordered[i].pos.y + ordered[i].height > box.pos.y)
  )
    return;
  const left = Math.min(
    ...containers.map((box) => headerLeft(box, diagram, headers)),
  );
  const right = Math.max(...containers.map(({ pos, width }) => pos.x + width));
  const commonLeft = Math.max(...containers.map(({ pos }) => pos.x));
  const commonRight = Math.min(
    ...containers.map(({ pos, width }) => pos.x + width),
  );
  if (commonLeft >= commonRight) return;
  if (
    topLevel.some(
      ({ id, pos, width, height }) =>
        !ids.has(id) &&
        pos.x < right &&
        pos.x + width > left &&
        containers.some(
          (box) => pos.y < box.pos.y + box.height && pos.y + height > box.pos.y,
        ),
    )
  )
    return;
  for (const box of containers) {
    box.pos.x = left;
    box.width = Math.ceil(right - left);
  }
}

// A long edge leaving a group can put its midpoint over another child.
// Prefer the clear vertical run between the group and the target.
function labelBelowGroup(
  edge: Diagram['connections'][number],
  diagram: Diagram,
  length: number,
) {
  const [parent] = edge.src.split('.');
  if (parent === edge.src || edge.dst.includes('.')) return false;
  const group = diagram.shapes.find((s) => s.id === parent);
  if (!group) return false;
  const bottom = group.pos.y + group.height;
  const i = edge.route.findIndex((point) => point.y > bottom);
  if (i < 1) return false;
  const start = edge.route[i - 1],
    end = edge.route[i];
  const gap = end.y - bottom;
  if (Math.abs(start.x - end.x) > 1 || gap < edge.labelHeight + 36)
    return false;
  const last = i === edge.route.length - 1;
  if (!last && i !== 1) return false;
  // Leave separate rows for short turns and through lines in the same gap.
  const offset = last ? length - gap * 0.42 : bottom - start.y + gap * 0.36;
  edge.labelPosition = 'UNLOCKED_MIDDLE';
  edge.labelPercentage = offset / length;
  return true;
}

function clearLabelCorners({ diagram }: CompileResponse) {
  for (const edge of diagram.connections) {
    if (
      !edge.label ||
      edge.labelPosition !== 'INSIDE_MIDDLE_CENTER' ||
      edge.isCurve ||
      edge.route.length < 2 ||
      edge.route.some((point) => !point)
    )
      continue;
    let length = 0;
    const segments = edge.route.slice(1).map((end, i) => {
      const start = edge.route[i];
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const size = Math.hypot(dx, dy);
      const segment = { offset: length, size, dx, dy };
      length += size;
      return segment;
    });
    if (labelBelowGroup(edge, diagram, length)) continue;
    const middle = length / 2;
    const segment = segments.find(
      ({ offset, size }) => middle >= offset && middle <= offset + size,
    );
    if (!segment) continue;
    // ELK rounds ports on curved shapes to whole pixels, even when the bend
    // sits on a half-pixel. Treat that subpixel drift as an orthogonal run.
    const labelExtent =
      Math.abs(segment.dy) < 1 ? edge.labelWidth : edge.labelHeight;
    const clearance = Math.min(
      middle - segment.offset,
      segment.offset + segment.size - middle,
    );
    if (clearance >= labelExtent / 2 + 8) continue;

    const horizontal = segments.find(
      ({ dy, size }) => Math.abs(dy) < 1 && size >= edge.labelWidth + 16,
    );
    const straight =
      horizontal ??
      segments.find(
        ({ dx, size }, i) =>
          Math.abs(dx) < 1 && i > 0 && size >= edge.labelHeight + 24,
      );
    if (!straight) continue;

    // Above a converging branch the neighboring path may be just one gap away.
    const converging =
      horizontal &&
      diagram.connections.some(
        (other) => other !== edge && other.dst === edge.dst,
      );
    const direction = horizontal ? straight.dx : straight.dy;
    edge.labelPosition = converging
      ? 'UNLOCKED_MIDDLE'
      : direction > 0
        ? 'UNLOCKED_TOP'
        : 'UNLOCKED_BOTTOM';
    edge.labelPercentage = (straight.offset + straight.size / 2) / length;
  }
}

function balanceTerminalBranches({ diagram, graph }: CompileResponse) {
  const direction = graph.root?.attributes.direction?.value;
  if (direction && direction !== 'down') return;
  for (const source of diagram.shapes) {
    const outgoing = diagram.connections.filter(({ src }) => src === source.id);
    if (
      outgoing.length !== 2 ||
      source.type !== 'rectangle' ||
      source.id.includes('.')
    )
      continue;
    const branches = outgoing.map((edge) => ({
      edge,
      target: diagram.shapes.find(({ id }) => id === edge.dst),
    }));
    const [left, right] = branches.sort(
      (a, b) => (a.target?.pos.x ?? 0) - (b.target?.pos.x ?? 0),
    );
    if (
      !left.target ||
      !right.target ||
      left.target.pos.y !== right.target.pos.y
    )
      continue;
    if (
      branches.some(
        ({ edge, target }) =>
          target?.type !== 'rectangle' ||
          target.id.includes('.') ||
          !['INSIDE_MIDDLE_CENTER', ''].includes(edge.labelPosition) ||
          diagram.connections.some(
            (other) =>
              other.src === edge.dst ||
              (other !== edge && other.dst === edge.dst),
          ),
      )
    )
      continue;

    const startY = source.pos.y + source.height;
    const endY = left.target.pos.y;
    const center = source.pos.x + source.width / 2;
    const leftX = left.target.pos.x + left.target.width / 2;
    const rightX = right.target.pos.x + right.target.width / 2;
    const inset = Math.min(
      source.width / 4,
      (center - leftX) / 2,
      (rightX - center) / 2,
    );
    const labelHeight = Math.max(left.edge.labelHeight, right.edge.labelHeight);
    if (inset < 8 || endY - startY < labelHeight + 28) continue;
    if (
      rightX - leftX <
      (left.edge.labelWidth + right.edge.labelWidth) / 2 + 12
    )
      continue;
    if (
      diagram.shapes.some(
        ({ pos, width, height }) =>
          pos.y < endY &&
          pos.y + height > startY &&
          pos.x < rightX &&
          pos.x + width > leftX,
      )
    )
      continue;

    const bendY = startY + 12;
    const labelY = (bendY + endY) / 2;
    const isLastRow = diagram.shapes.every(({ pos }) => pos.y <= endY);
    const arrowGap = isLastRow && labelHeight > 0 ? 8 : 0;
    const arrowY = endY + arrowGap;
    left.target.pos.y = arrowY;
    right.target.pos.y = arrowY;
    for (const [edge, startX, endX] of [
      [left.edge, center - inset, leftX],
      [right.edge, center + inset, rightX],
    ] as const) {
      edge.route = [
        { x: startX, y: startY },
        { x: startX, y: bendY },
        { x: endX, y: bendY },
        { x: endX, y: arrowY },
      ];
      edge.isCurve = false;
      edge.labelPosition = 'UNLOCKED_MIDDLE';
      edge.labelPercentage =
        1 - (arrowY - labelY) / (arrowY - startY + Math.abs(endX - startX));
    }
  }
}

function balanceRightBranchPorts(
  source: CompileResponse['diagram']['shapes'][number],
  upper: CompileResponse['diagram']['connections'][number],
  lower: CompileResponse['diagram']['connections'][number],
  diagram: CompileResponse['diagram'],
) {
  const target = diagram.shapes.find(({ id }) => id === lower.dst);
  if (target?.type !== 'rectangle' || source.type !== 'rectangle') return;
  if (
    diagram.connections.some((edge) => edge !== lower && edge.dst === lower.dst)
  )
    return;
  const portGap = 14;
  const upperEnd = upper.route[3].y;
  const lowerEnd = Math.max(
    lower.route[3].y,
    2 * (source.pos.y + 5) + portGap - upperEnd,
  );
  const center = (upperEnd + lowerEnd) / 2;
  if (
    lowerEnd > target.pos.y + target.height - 8 ||
    center + portGap / 2 > source.pos.y + source.height - 7
  )
    return;
  if ((lowerEnd - upperEnd - portGap) / 2 < 16) return;
  upper.route[0].y = upper.route[1].y = center - portGap / 2;
  lower.route[0].y = lower.route[1].y = center + portGap / 2;
  lower.route[2].y = lower.route[3].y = lowerEnd;
}

function alignRightBranchBends({ diagram }: CompileResponse) {
  for (const source of diagram.shapes) {
    const edges = diagram.connections.filter(({ src }) => src === source.id);
    if (
      edges.length !== 2 ||
      edges.some(
        ({ route, isCurve }) =>
          isCurve || route.length !== 4 || route.some((point) => !point),
      )
    )
      continue;
    const [upperEdge, lowerEdge] = edges.sort(
      (a, b) => a.route[0].y - b.route[0].y,
    );
    const { route: upper } = upperEdge;
    const { route: lower } = lowerEdge;
    if (
      [upper, lower].some(
        ([start, bend, turn, end]) =>
          start.y !== bend.y ||
          bend.x !== turn.x ||
          turn.y !== end.y ||
          start.x >= bend.x ||
          bend.x >= end.x,
      )
    )
      continue;
    if (upper[2].y >= upper[1].y || lower[2].y <= lower[1].y) continue;

    // Share the bend column when the two turns head away from one another.
    const x = Math.min(upper[1].x, lower[1].x);
    const route = upper[1].x > x ? upper : lower;
    const [, bend, turn, end] = route;
    if (
      diagram.shapes.some(
        ({ pos, width, height }) =>
          pos.x > source.pos.x + source.width &&
          pos.x < end.x &&
          pos.x + width > x &&
          pos.y < Math.max(bend.y, turn.y) &&
          pos.y + height > Math.min(bend.y, turn.y),
      )
    )
      continue;
    bend.x = turn.x = x;
    balanceRightBranchPorts(source, upperEdge, lowerEdge, diagram);

    const labelInset = 16;
    if (
      edges.every(
        ({ label, labelWidth, labelPosition, route }) =>
          label &&
          labelPosition === 'INSIDE_MIDDLE_CENTER' &&
          route[3].x - x >= labelInset + labelWidth + 12,
      )
    ) {
      for (const edge of edges) {
        const [start, elbow, corner, target] = edge.route;
        const turnLength = Math.abs(corner.y - elbow.y);
        const routeLength = target.x - start.x + turnLength;
        edge.labelPosition = 'UNLOCKED_MIDDLE';
        edge.labelPercentage =
          (x - start.x + turnLength + labelInset + edge.labelWidth / 2) /
          routeLength;
      }
    }
  }
}

function separateFeedbackEdges({ diagram, graph }: CompileResponse) {
  const direction = graph.root?.attributes.direction?.value;
  if (direction && direction !== 'down') return;
  for (const edge of diagram.connections) {
    if (!edge.label || edge.labelPosition !== 'INSIDE_MIDDLE_CENTER') continue;
    const source = diagram.shapes.find(({ id }) => id === edge.src);
    const target = diagram.shapes.find(({ id }) => id === edge.dst);
    if (source?.type !== 'rectangle' || target?.type !== 'rectangle') continue;
    if (source.pos.y <= target.pos.y + target.height) continue;
    const reverse = diagram.connections.filter(
      ({ src, dst }) => src === edge.dst && dst === edge.src,
    );
    if (reverse.length !== 1 || !reverse[0].label) continue;
    if (
      diagram.connections.filter(
        ({ src, dst }) => src === edge.src && dst === edge.dst,
      ).length !== 1
    )
      continue;

    const startY = source.pos.y + source.height / 2;
    const endY = target.pos.y + target.height / 2;
    const left = Math.min(source.pos.x, target.pos.x);
    const right = Math.max(source.pos.x, target.pos.x);
    const bendX = left - 24;
    if (
      diagram.shapes.some(
        ({ id, pos, width, height }) =>
          id !== source.id &&
          id !== target.id &&
          pos.x <= right &&
          pos.x + width >= bendX - edge.labelWidth - 12 &&
          pos.y <= startY &&
          pos.y + height >= endY,
      )
    )
      continue;

    edge.route = [
      { x: source.pos.x, y: startY },
      { x: bendX, y: startY },
      { x: bendX, y: endY },
      { x: target.pos.x, y: endY },
    ];
    edge.isCurve = false;
    edge.labelPosition = 'UNLOCKED_TOP';
    edge.labelPercentage =
      (source.pos.x - bendX + (startY - endY) / 2) /
      (source.pos.x + target.pos.x - 2 * bendX + startY - endY);
  }
}

function straightenDownwardEntries({ diagram, graph }: CompileResponse) {
  const direction = graph.root?.attributes.direction?.value;
  if (direction && direction !== 'down') return;
  for (const edge of diagram.connections) {
    if (
      edge.labelPosition !== 'INSIDE_MIDDLE_CENTER' ||
      edge.route.length < 3 ||
      edge.route.length > 4 ||
      edge.route.some((point) => !point)
    )
      continue;
    const source = diagram.shapes.find(({ id }) => id === edge.src);
    if (source?.type !== 'rectangle') continue;
    const start = edge.route[0];
    const end = edge.route.at(-1);
    if (
      Math.abs(start.y - source.pos.y - source.height) > 2 ||
      end.y - start.y < 36 ||
      edge.route.some((point, i) => i > 0 && point.y < edge.route[i - 1].y)
    )
      continue;

    const offset = Math.abs(start.x - end.x);
    if (
      offset < 24 &&
      end.x >= source.pos.x + 8 &&
      end.x <= source.pos.x + source.width - 8
    ) {
      edge.route = [{ x: end.x, y: source.pos.y + source.height }, end];
      edge.isCurve = false;
      continue;
    }
    if (offset < Math.max(32, edge.labelWidth / 2)) continue;
    const y = (start.y + end.y) / 2;
    if (
      diagram.shapes.some(
        ({ pos, width, height }) =>
          pos.y < end.y &&
          pos.y + height > start.y &&
          pos.x < Math.max(start.x, end.x) &&
          pos.x + width > Math.min(start.x, end.x),
      )
    )
      continue;
    edge.route = [start, { x: start.x, y }, { x: end.x, y }, end];
    edge.isCurve = false;
    edge.labelPosition =
      start.x < end.x ? 'OUTSIDE_TOP_CENTER' : 'OUTSIDE_BOTTOM_CENTER';
  }
}

function straightenReturnCorridors({ diagram }: CompileResponse) {
  for (const edge of diagram.connections) {
    const route = edge.route;
    if (
      !edge.strokeDash ||
      edge.isCurve ||
      route.length !== 8 ||
      route.some((point) => !point)
    )
      continue;
    const [, bottom, entry, before, after, exit, top] = route;
    if (
      bottom.y !== entry.y ||
      entry.x !== before.x ||
      before.y !== after.y ||
      after.x !== exit.x ||
      exit.y !== top.y ||
      !(exit.y < after.y && before.y < entry.y) ||
      Math.abs(entry.x - exit.x) > 32 ||
      Math.min(entry.x, exit.x) <= Math.max(bottom.x, top.x)
    )
      continue;

    const left = Math.min(entry.x, exit.x);
    const right = Math.max(entry.x, exit.x);
    if (
      diagram.shapes.some(
        ({ pos, width, height }) =>
          pos.x <= right + 8 &&
          pos.x + width >= left - 8 &&
          pos.y <= entry.y &&
          pos.y + height >= exit.y,
      )
    )
      continue;

    // Use the outer column for the full return so the short jog disappears.
    edge.route = [
      route[0],
      bottom,
      { x: right, y: entry.y },
      { x: right, y: exit.y },
      top,
      route[7],
    ];
  }
}

function refineElkLayout(
  compiled: CompileResponse,
  { grid, headers }: ReturnType<typeof planLayout>,
  isFlatGraph: boolean,
) {
  if (!grid) alignStackedContainers(compiled, headers);
  balanceTerminalBranches(compiled);
  if (isFlatGraph) {
    separateFeedbackEdges(compiled);
    straightenDownwardEntries(compiled);
  }
  alignRightBranchBends(compiled);
  straightenReturnCorridors(compiled);
  clearLabelCorners(compiled);
}

async function arrangeDiagram(
  engine: D2,
  themed: string,
  initial: CompileResponse,
  containers: Set<string>,
) {
  const native = nativeLayout(initial);
  if (native === 'stacked-grid') {
    alignGridBranches(initial, containers);
    return initial;
  }
  if (native === 'authored') return initial;
  const elk = { ...renderOptions, layout: 'elk' } as const;
  if (native === 'fields') {
    const direction =
      initial.graph.root?.attributes.direction?.value || 'right';
    return engine.compile(`direction: ${direction}\n${themed}`, elk);
  }
  const plan = planLayout(initial, containers);
  const { grid, styles } = plan;
  if (!grid && !styles.length) return initial;
  const isFlatGraph =
    containers.size === 0 &&
    initial.diagram.connections.length > 0 &&
    initial.diagram.shapes.every(({ type }) =>
      ['rectangle', 'cylinder', 'diamond', 'queue', 'oval'].includes(type),
    );
  const useElk = containers.size > 0 || isFlatGraph;
  const result = await engine.compile(
    [useElk ? compactSpacing : '', themed, grid, ...styles].join('\n'),
    useElk ? elk : renderOptions,
  );
  if (useElk) refineElkLayout(result, plan, isFlatGraph);
  return result;
}

export async function compileD2(engine: D2, source: string) {
  const themed = [source, d2Defaults].join('\n');
  const initial = await engine.compile(themed, renderOptions);
  const containers = new Set(
    initial.diagram.shapes
      .filter(({ id }) => id.includes('.'))
      .map(({ id }) => id.slice(0, id.lastIndexOf('.'))),
  );
  // Automatic layout is optional. Never lose a valid authored diagram.
  const compiled = await arrangeDiagram(
    engine,
    themed,
    initial,
    containers,
  ).catch(() => initial);
  compiled.renderOptions.pad = compiled.diagram.config?.pad ?? 16;
  applyD2Palette(compiled, containers, source);
  return compiled;
}

async function renderD2Block(
  engine: D2,
  block: Element,
  isActive: () => boolean,
  status: (message: string) => void,
) {
  try {
    const source = block.querySelector('code')!.textContent;
    const compiled = await compileD2(engine, source);
    if (!isActive()) return;
    const svg = await engine.render(compiled.diagram, compiled.renderOptions);
    if (!isActive()) return;
    // Use SVG image mode so diagram content cannot execute or fetch resources.
    const image = document.createElement('img');
    image.className = 'd2-diagram';
    image.dataset.source = source;
    image.alt = 'D2 架构或系统关系图';
    image.src = `data:image/svg+xml;base64,${encodeBytes(new TextEncoder().encode(svg), 'Base64')}`;
    await image.decode();
    if (isActive()) block.replaceWith(image);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isActive()) status(`D2 图表渲染失败：${message}`);
  }
}

export async function renderD2(
  root: HTMLElement,
  status: (message: string) => void,
  isCurrent: () => boolean,
) {
  const blocks = [...root.querySelectorAll('pre:has(> code.language-d2)')];
  if (!blocks.length) return;
  const { D2 } = await import('@d2lang/d2');
  if (!isCurrent()) return;
  const engine = new D2();
  try {
    for (const block of blocks) {
      if (!isCurrent()) return;
      const isActive = () => isCurrent() && root.contains(block);
      await renderD2Block(engine, block, isActive, status);
    }
  } finally {
    await engine.dispose();
  }
}

import { encodeBytes } from './tools/shared/bytes';
import type {
  Attributes,
  CompileOptions,
  CompileResponse,
  D2,
} from '@d2lang/d2';

const renderOptions = {
  pad: 12,
  scale: 1,
  animateInterval: 0,
} satisfies CompileOptions;

const compactSpacing = [
  'vars.d2-config.data.elk-nodeNode: 14',
  'vars.d2-config.data.elk-nodeNodeBetweenLayers: 32',
  'vars.d2-config.data.elk-edgeNodeBetweenLayers: 16',
  'vars.d2-config.data.elk-padding: "[top=32,left=20,bottom=18,right=20]"',
].join('\n');

const flatSpacing = [
  'vars.d2-config.data.elk-nodeNode: 14',
  'vars.d2-config.data.elk-nodeNodeBetweenLayers: 20',
  'vars.d2-config.data.elk-edgeNodeBetweenLayers: 8',
  'vars.d2-config.data.elk-edgeEdgeBetweenLayers: 10',
].join('\n');

const componentFill = '#F4F4F2';
const layerFill = '#F9F9F7';

const neutralPalette = {
  n1: '#242C29',
  n2: '#5F6D63',
  b1: '#727772',
  b4: layerFill,
  b5: componentFill,
  b6: componentFill,
  aa4: '#E6E8E4',
  aa5: componentFill,
  ab4: '#E6E8E4',
  ab5: componentFill,
};

function layerDefaults(id: string, attributes: Attributes, neutral: boolean) {
  const { style } = attributes;
  return [
    !attributes.labelPosition && `${id}.label.near: top-left`,
    !style?.fontColor && neutral && `${id}.style.font-color: "#59635D"`,
    !style?.fill && neutral && `${id}.style.fill: "${layerFill}"`,
    !style?.stroke && neutral && `${id}.style.stroke: "#D6DAD4"`,
    !style?.strokeWidth && `${id}.style.stroke-width: 1`,
    !style?.borderRadius && `${id}.style.border-radius: 8`,
  ].filter(Boolean);
}

function compactShapes({ diagram, graph }: CompileResponse) {
  const containers = new Set(
    diagram.shapes.map(({ id }) => id.slice(0, id.lastIndexOf('.'))),
  );
  return diagram.shapes.flatMap(({ id, type, height, pos }) => {
    if (!/^[a-z][\w-]*(\.[a-z][\w-]*)*$/i.test(id)) return [];
    if (type !== 'rectangle' && type !== 'cylinder') return [];
    const name = id.slice(id.lastIndexOf('.') + 1);
    const byName = graph.objects.filter((object) => object?.id === name);
    // D2 graph objects expose local IDs. Match their compiled position when
    // multiple containers have children with the same name.
    const matches =
      byName.length > 1
        ? byName.filter(
            (object) =>
              object?.box?.TopLeft?.x === pos.x &&
              object.box.TopLeft.y === pos.y,
          )
        : byName;
    if (matches.length !== 1) return [];
    const attributes = matches[0]?.attributes;
    if (!attributes || attributes.language) return [];
    if (containers.has(id))
      return layerDefaults(id, attributes, graph.theme?.id === 1);
    const targetHeight = Math.max(
      type === 'cylinder' ? 72 : 42,
      attributes.labelDimensions.height + (type === 'cylinder' ? 28 : 16),
    );
    return [
      !attributes?.height &&
        !attributes?.icon &&
        targetHeight < height &&
        `${id}.height: ${targetHeight}`,
      !attributes?.style.strokeWidth && `${id}.style.stroke-width: 1`,
      type === 'rectangle' &&
        !attributes?.style.borderRadius &&
        `${id}.style.border-radius: 6`,
    ].filter(Boolean);
  });
}

function compactLayers({ diagram, graph }: CompileResponse) {
  const root = graph.root?.attributes;
  if (root?.gridRows || root?.gridColumns || diagram.config?.layoutEngine)
    return '';
  if (root?.direction?.value && root.direction.value !== 'down') return '';
  if (
    diagram.layers?.length ||
    diagram.scenarios?.length ||
    diagram.steps?.length
  )
    return '';

  const topLevel = diagram.shapes.filter(({ id }) => !id.includes('.'));
  const layers = topLevel.filter(({ id }) =>
    diagram.shapes.some((shape) => shape.id.startsWith(id + '.')),
  );
  if (
    layers.length !== topLevel.length ||
    layers.length < 2 ||
    layers.some(
      ({ id, type }) => type !== 'rectangle' || !/^[a-z][\w-]*$/i.test(id),
    )
  )
    return '';
  if (
    graph.objects.some(
      (object) =>
        layers.some(({ id }) => id === object?.id) && object?.attributes.width,
    )
  )
    return '';

  // An explicit downward direction also stacks independent containers.
  const transitions = new Set(
    diagram.connections.map(
      ({ src, dst }) => `${src.split('.')[0]}:${dst.split('.')[0]}`,
    ),
  );
  const independent =
    root?.direction?.value === 'down' &&
    [...transitions].every((pair) => {
      const [source, target] = pair.split(':');
      return source === target;
    });
  if (
    !independent &&
    !topLevel
      .slice(1)
      .every(({ id }, i) => transitions.has(`${topLevel[i].id}:${id}`))
  )
    return '';

  if (independent) {
    return [
      'grid-columns: 1',
      'vertical-gap: 24',
      ...layers
        .filter(
          ({ id }) =>
            !graph.objects.find((object) => object?.id === id)?.attributes
              .direction?.value,
        )
        .map(({ id }) => `${id}.direction: right`),
    ].join('\n');
  }

  const width = Math.max(...layers.map((layer) => layer.width));
  return [
    'grid-columns: 1',
    'vertical-gap: 24',
    ...layers.map(({ id }) => `${id}.width: ${width}`),
  ].join('\n');
}

function alignStackedContainers({ diagram, graph }: CompileResponse) {
  const root = graph.root?.attributes;
  if (root?.gridRows || root?.gridColumns) return;
  const topLevel = diagram.shapes.filter(({ id }) => !id.includes('.'));
  const containers = topLevel.filter(
    ({ id, type }) =>
      type === 'rectangle' &&
      diagram.shapes.some((shape) => shape.id.startsWith(id + '.')),
  );
  if (containers.length < 2) return;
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
  const left = Math.min(...containers.map(({ pos }) => pos.x));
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
    box.width = right - left;
  }
}

function clearLabelCorners({ diagram }: CompileResponse) {
  for (const edge of diagram.connections) {
    if (
      !edge.label ||
      edge.labelPosition !== 'INSIDE_MIDDLE_CENTER' ||
      edge.isCurve ||
      edge.route.length < 3 ||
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
    const middle = length / 2;
    const segment = segments.find(
      ({ offset, size }) => middle >= offset && middle <= offset + size,
    );
    if (!segment) continue;
    const labelExtent = segment.dy === 0 ? edge.labelWidth : edge.labelHeight;
    const clearance = Math.min(
      middle - segment.offset,
      segment.offset + segment.size - middle,
    );
    if (clearance >= labelExtent / 2 + 8) continue;

    const horizontal = segments.find(
      ({ dy, size }) => dy === 0 && size >= edge.labelWidth + 16,
    );
    const straight =
      horizontal ??
      segments.find(
        ({ dx, size }, i) => dx === 0 && i > 0 && size >= edge.labelHeight + 24,
      );
    if (!straight) continue;

    // Keep the label above a horizontal run or to the right of a vertical run.
    edge.labelPosition =
      straight.dx > 0 || straight.dy > 0 ? 'UNLOCKED_TOP' : 'UNLOCKED_BOTTOM';
    edge.labelPercentage = (straight.offset + straight.size / 2) / length;
  }
}

function balanceTerminalBranches({ diagram, graph }: CompileResponse) {
  const direction = graph.root?.attributes.direction?.value;
  if (direction && direction !== 'down') return;
  for (const source of diagram.shapes) {
    const outgoing = diagram.connections.filter(({ src }) => src === source.id);
    if (outgoing.length !== 2 || source.type !== 'rectangle') continue;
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

async function renderDiagram(engine: D2, source: string) {
  const themed = [
    'vars.d2-config.theme: 1',
    '**.style.font-size: 14',
    '(** -> **)[*].style.font-size: 14',
    source,
  ].join('\n');
  let compiled = await engine.compile(themed, renderOptions);
  const layout = compactLayers(compiled);
  const styles = compactShapes(compiled);
  const hasContainers = compiled.diagram.shapes.some(({ id }) =>
    id.includes('.'),
  );
  const isFlatGraph =
    !hasContainers &&
    compiled.diagram.connections.length > 0 &&
    compiled.diagram.shapes.every(({ type }) =>
      ['rectangle', 'cylinder'].includes(type),
    );
  const useCompactElk =
    (hasContainers || isFlatGraph) && !compiled.diagram.config?.layoutEngine;
  if (layout || styles.length) {
    try {
      const spacing = isFlatGraph ? flatSpacing : compactSpacing;
      compiled = await engine.compile(
        [useCompactElk ? spacing : '', themed, layout, ...styles].join('\n'),
        { ...renderOptions, ...(useCompactElk && { layout: 'elk' }) },
      );
      if (useCompactElk && !layout) alignStackedContainers(compiled);
      if (useCompactElk && isFlatGraph) balanceTerminalBranches(compiled);
      if (useCompactElk && isFlatGraph) separateFeedbackEdges(compiled);
      if (useCompactElk && isFlatGraph) straightenDownwardEntries(compiled);
      if (useCompactElk) alignRightBranchBends(compiled);
      if (useCompactElk) straightenReturnCorridors(compiled);
      if (useCompactElk) clearLabelCorners(compiled);
    } catch {
      // Fall back to the successfully compiled authored layout.
    }
  }
  const options = compiled.renderOptions;
  return engine.render(compiled.diagram, {
    ...options,
    themeOverrides:
      options.themeID === 1
        ? { ...neutralPalette, ...options.themeOverrides }
        : options.themeOverrides,
  });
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
      try {
        const source = block.querySelector('code')!.textContent;
        const svg = await renderDiagram(engine, source);
        if (!isCurrent() || !root.contains(block)) continue;
        // Use SVG image mode so diagram content cannot execute or fetch resources.
        const image = document.createElement('img');
        image.className = 'd2-diagram';
        image.dataset.source = source;
        image.alt = 'D2 架构或系统关系图';
        image.src = `data:image/svg+xml;base64,${encodeBytes(new TextEncoder().encode(svg), 'Base64')}`;
        await image.decode();
        if (isCurrent() && root.contains(block)) block.replaceWith(image);
      } catch (error) {
        if (isCurrent())
          status(
            `D2 图表渲染失败：${error instanceof Error ? error.message : String(error)}`,
          );
      }
    }
  } finally {
    await engine.dispose();
  }
}

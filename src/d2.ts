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
  return diagram.shapes.flatMap(({ id, type, height }) => {
    if (!/^[a-z][\w-]*(\.[a-z][\w-]*)*$/i.test(id)) return [];
    if (type !== 'rectangle' && type !== 'cylinder') return [];
    const name = id.slice(id.lastIndexOf('.') + 1);
    const matches = graph.objects.filter((object) => object?.id === name);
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

  // Only stack a chain of containers in declaration order.
  const transitions = new Set(
    diagram.connections.map(
      ({ src, dst }) => `${src.split('.')[0]}:${dst.split('.')[0]}`,
    ),
  );
  if (
    !topLevel
      .slice(1)
      .every(({ id }, i) => transitions.has(`${topLevel[i].id}:${id}`))
  )
    return '';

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
    compiled.diagram.connections.length > 0 &&
    compiled.diagram.shapes.every(({ type }) =>
      ['rectangle', 'cylinder'].includes(type),
    );
  const useCompactElk =
    (hasContainers || isFlatGraph) && !compiled.diagram.config?.layoutEngine;
  if (layout || styles.length) {
    try {
      compiled = await engine.compile(
        [useCompactElk ? compactSpacing : '', themed, layout, ...styles].join(
          '\n',
        ),
        { ...renderOptions, ...(useCompactElk && { layout: 'elk' }) },
      );
      if (useCompactElk && !layout) alignStackedContainers(compiled);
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

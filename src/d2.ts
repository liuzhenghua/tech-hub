import { encodeBytes } from './tools/shared/bytes';
import type { CompileOptions, CompileResponse, D2 } from '@d2lang/d2';

const renderOptions = {
  pad: 12,
  scale: 1,
  animateInterval: 0,
} satisfies CompileOptions;

function layerDefaults(id: string, graph: CompileResponse['graph']) {
  const attributes = graph.objects.find(
    (object) => object?.id === id,
  )?.attributes;
  const style = attributes?.style;
  return [
    !attributes?.labelPosition && `${id}.label.near: top-left`,
    !style?.fontSize && `${id}.style.font-size: 18`,
    !style?.fill && graph.theme?.id === 1 && `${id}.style.fill: "#F3F4F5"`,
    !style?.stroke && graph.theme?.id === 1 && `${id}.style.stroke: "#B9BEC4"`,
    !style?.borderRadius && `${id}.style.border-radius: 8`,
  ].filter(Boolean);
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

  const layers = diagram.shapes.filter(({ id }) => !id.includes('.'));
  if (
    layers.length < 2 ||
    layers.some(
      ({ id, type }) =>
        type !== 'rectangle' ||
        !/^[a-z][\w-]*$/i.test(id) ||
        !diagram.shapes.some((shape) => shape.id.startsWith(id + '.')),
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
    !layers
      .slice(1)
      .every(({ id }, i) => transitions.has(`${layers[i].id}:${id}`))
  )
    return '';

  const width = Math.max(...layers.map((layer) => layer.width));
  return [
    'grid-columns: 1',
    'vertical-gap: 30',
    ...layers.flatMap(({ id }) => [
      `${id}.width: ${width}`,
      ...layerDefaults(id, graph),
    ]),
  ].join('\n');
}

async function renderDiagram(engine: D2, source: string) {
  const themed = `vars.d2-config.theme: 1\n${source}`;
  const compiled = await engine.compile(themed, renderOptions);
  const layout = compactLayers(compiled);
  if (layout) {
    try {
      return await engine.renderSVG(`${themed}\n${layout}`, {
        ...renderOptions,
        layout: 'elk',
      });
    } catch {
      // Fall back to the successfully compiled authored layout.
    }
  }
  return engine.render(compiled.diagram, compiled.renderOptions);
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

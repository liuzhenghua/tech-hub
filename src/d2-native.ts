import type { CompileResponse, GraphObject } from '@d2lang/d2';

function needsNativePosition(object?: GraphObject) {
  const attrs = object?.attributes;
  return (
    // Resizing individual cells can disturb an authored nested grid.
    attrs?.gridRows != null ||
    attrs?.gridColumns != null ||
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

  // ELK can connect individual SQL fields at the sides of tables.
  const direction = root?.direction.value;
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

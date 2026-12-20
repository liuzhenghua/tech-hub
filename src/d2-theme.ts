import type { CompileResponse, Diagram, Shape } from '@d2lang/d2';
import { diagramPalette as palette } from './diagram-palette';

// D2's glob filters are evaluated against the preceding declarations. Classes
// can supply styles indirectly, so leave their typography and geometry alone.
export const d2Defaults = [
  '**: { !&class: *; !&style.font-size: *; style.font-size: 15 }',
  '**: { !&class: *; !&style.stroke-width: *; style.stroke-width: 1 }',
  '**: { &shape: rectangle; !&class: *; !&style.border-radius: *; style.border-radius: 10 }',
  '(** -> **)[*]: { !&class: *; !&style.font-size: *; style.font-size: 13 }',
  '(** -> **)[*]: { !&class: *; !&style.stroke-width: *; style.stroke-width: 1 }',
  '(** -> **)[*]: { !&class: *; !&style.italic: *; style.italic: false }',
].join('\n');

function entryIds({ connections }: Diagram) {
  const starts = new Set<string>();
  const ends = new Set<string>();
  for (const { src, dst, srcArrow, dstArrow } of connections) {
    if (dstArrow !== 'none') {
      starts.add(src);
      ends.add(dst);
    }
    if (srcArrow !== 'none') {
      starts.add(dst);
      ends.add(src);
    }
  }
  for (const end of ends) starts.delete(end);
  return starts;
}

function shapePalette(
  { id, type }: Shape,
  containers: Set<string>,
  entries: Set<string>,
) {
  if (containers.has(id)) return palette.neutral;
  if (type === 'diamond') return palette.amber;
  if (type === 'cylinder' || type === 'queue') return palette.violet;
  if (type === 'person' || type === 'oval') return palette.teal;
  if (type === 'rectangle')
    return entries.has(id) ? palette.teal : palette.blue;
}

export function applyD2Palette(
  { diagram, renderOptions }: CompileResponse,
  containers: Set<string>,
  source: string,
) {
  // An omitted theme and an explicit theme 0 have the same compiled ID.
  if (
    renderOptions.themeID !== 0 ||
    renderOptions.darkThemeID != null ||
    renderOptions.themeOverrides ||
    renderOptions.darkThemeOverrides ||
    (/\bd2-config\b/i.test(source) && /\btheme["']?\s*:/i.test(source))
  )
    return;
  renderOptions.themeOverrides = {
    n1: palette.ink,
    n2: palette.muted,
    b1: palette.line,
    b2: palette.neutral.stroke,
  };
  const entries = entryIds(diagram);
  for (const shape of diagram.shapes) {
    // SQL field names use the same theme slot as ordinary container borders.
    if (shape.type === 'sql-table' && shape.primaryAccentColor === 'B2')
      shape.primaryAccentColor = palette.blue.text;
    // D2 preserves authored colors as literals, including those set by classes.
    // Only replace unresolved theme slots, never a literal color or gradient.
    if (!/^(N|B|AA|AB)\d$/.test(shape.fill)) continue;
    const colors = shapePalette(shape, containers, entries);
    if (!colors) continue;
    shape.fill = colors.fill;
    if (shape.stroke === 'B1') shape.stroke = colors.stroke;
    if ('color' in shape && shape.color === 'N1') shape.color = colors.text;
  }
  for (const edge of diagram.connections) {
    if (edge.color === 'N1') edge.color = palette.muted;
  }
}

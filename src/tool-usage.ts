export const recentToolsKey = 'tool-recent-ids';
const toolIds = [
  'json',
  'strings',
  'clipboard',
  'markdown',
  'jwt',
  'encoding',
  'digest',
  'crypto',
  'generator',
  'pdf',
  'image-crop',
  'image-compress',
  'image-text',
  'timestamp',
  'diff',
  'regex',
  'lan-transfer',
] as const;
type ToolId = (typeof toolIds)[number];

function isToolId(value: unknown): value is ToolId {
  return typeof value === 'string' && toolIds.includes(value as ToolId);
}

export function readRecentTools(): ToolId[] {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(recentToolsKey) || '[]',
    );
    return Array.isArray(value) ? [...new Set(value.filter(isToolId))] : [];
  } catch {
    return [];
  }
}

export function recordUsage(id: string, initial = false): void {
  if (!isToolId(id)) return;
  const navigation = performance.getEntriesByType('navigation')[0] as
    PerformanceNavigationTiming | undefined;
  if (initial && navigation?.type === 'reload') return;
  const recent = readRecentTools();
  if (recent[0] === id) return;
  try {
    localStorage.setItem(
      recentToolsKey,
      JSON.stringify([id, ...recent.filter((tool) => tool !== id)]),
    );
  } catch {
    /* The catalog still works in its default order without storage. */
  }
}

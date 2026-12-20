import type { Mermaid, MermaidConfig } from 'mermaid';
import type { FlowDB } from 'mermaid/dist/diagrams/flowchart/flowDb.js';
import type { FlowVertex } from 'mermaid/dist/diagrams/flowchart/types.js';
import { diagramPalette } from './diagram-palette';

const { blue, teal, violet, amber, neutral, ink, muted, line } = diagramPalette;
const fontFamily =
  'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';

const themeVariables = {
  background: '#ffffff',
  useGradient: false,
  dropShadow: 'none',
  primaryColor: blue.fill,
  primaryBorderColor: blue.stroke,
  primaryTextColor: blue.text,
  secondaryColor: teal.fill,
  secondaryBorderColor: teal.stroke,
  secondaryTextColor: teal.text,
  tertiaryColor: neutral.fill,
  tertiaryBorderColor: neutral.stroke,
  tertiaryTextColor: neutral.text,
  mainBkg: blue.fill,
  nodeBkg: blue.fill,
  nodeBorder: blue.stroke,
  nodeTextColor: blue.text,
  lineColor: line,
  defaultLinkColor: line,
  arrowheadColor: line,
  textColor: ink,
  titleColor: neutral.text,
  clusterBkg: neutral.fill,
  clusterBorder: neutral.stroke,
  edgeLabelBackground: '#ffffff',
  actorBkg: teal.fill,
  actorBorder: teal.stroke,
  actorTextColor: teal.text,
  actorLineColor: '#B4C1CF',
  signalColor: line,
  signalTextColor: ink,
  activationBkgColor: blue.fill,
  activationBorderColor: blue.stroke,
  labelBoxBkgColor: violet.fill,
  labelBoxBorderColor: violet.stroke,
  labelTextColor: violet.text,
  loopTextColor: muted,
  noteBkgColor: amber.fill,
  noteBorderColor: amber.stroke,
  noteTextColor: amber.text,
  sequenceNumberColor: '#ffffff',
};

const config: MermaidConfig = {
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'base',
  look: 'classic',
  fontFamily,
  themeVariables: { fontSize: '15px' },
  themeCSS: `
    .node.default > rect.basic, .cluster > rect, rect.actor { rx: 9px; ry: 9px; }
    rect.note { rx: 6px; ry: 6px; }
    .nodeLabel p, .edgeLabel p { color: inherit; margin: 0; }
    .edgeLabel span.edgeLabel { font-size: 13px; }
    .cluster-label { font-weight: 600; }
    .flowchart-link, .messageLine0, .messageLine1 { stroke-linecap: round; stroke-linejoin: round; }
    .actor-line { stroke-width: 1px; stroke-dasharray: 5 5; }
    .loopLine { stroke-width: 1px; stroke-dasharray: 5 4; }
  `,
  flowchart: {
    curve: 'rounded',
    wrappingWidth: 250,
    minNodeWidth: 44,
    padding: 10,
    nodeSpacing: 30,
    rankSpacing: 34,
    subGraphTitleMargin: { top: 6, bottom: 8 },
  },
  sequence: {
    width: 116,
    height: 46,
    actorMargin: 40,
    messageMargin: 34,
    noteMargin: 12,
    actorFontFamily: fontFamily,
    actorFontSize: 15,
    actorFontWeight: 500,
    messageFontFamily: fontFamily,
    messageFontSize: 14,
    noteFontFamily: fontFamily,
    noteFontSize: 14,
  },
};

export function configureMermaid(mermaid: Mermaid) {
  mermaid.initialize(config);
  // Mermaid reapplies initialize() colors even to explicitly authored themes.
  // Site defaults allow a diagram's own theme to replace the whole palette.
  mermaid.mermaidAPI.updateSiteConfig({ themeVariables });
}

function flowStyle(vertex: FlowVertex, entry: boolean) {
  const { id, type, styles, classes } = vertex;
  if (styles.length || classes.length || !/^[\p{L}\p{N}_-]+$/u.test(id))
    return [];
  const decision = ['diamond', 'diam', 'decision', 'question'].includes(
    type ?? '',
  );
  const storage = [
    'cylinder',
    'cyl',
    'database',
    'db',
    'datastore',
    'data-store',
  ].includes(type ?? '');
  if (!decision && !storage && !entry && type !== 'stadium') return [];

  const color = decision ? amber : storage ? violet : teal;
  const style = `style ${id} fill:${color.fill},stroke:${color.stroke},color:${color.text}`;
  // Route edges around the compact decision before layout, retaining a non-color cue.
  return decision
    ? [`${id}@{ shape: rounded }`, style + ',stroke-dasharray:4 3']
    : [style];
}

function entryIds(edges: ReturnType<FlowDB['getEdges']>) {
  const starts = new Set<string>();
  const ends = new Set<string>();
  for (const { start, end, type } of edges) {
    if (type === 'arrow_open') continue;
    starts.add(start);
    ends.add(end);
    if (type?.startsWith('double_')) ends.add(start);
  }
  for (const id of ends) starts.delete(id);
  return starts;
}

function hasTheme(config: MermaidConfig) {
  return (
    config.theme ||
    config.themeVariables ||
    config.themeCSS ||
    config.look ||
    config.flowchart?.theme ||
    config.flowchart?.look
  );
}

export async function flowchartSource(mermaid: Mermaid, source: string) {
  try {
    if (!mermaid.detectType(source).startsWith('flowchart')) return source;
    if (source.includes('%%{') || source.trimStart().startsWith('---')) {
      const result = await mermaid.parse(source, { suppressErrors: true });
      if (!result || hasTheme(result.config)) return source;
    }
    const diagram = await mermaid.mermaidAPI.getDiagramFromText(source);
    const db = diagram.db as FlowDB;
    if (db.getClasses().has('default')) return source;
    const edges = db.getEdges();
    const reserved = new Set([
      ...edges.map(({ id }) => id),
      ...db.getSubGraphs().map(({ id }) => id),
    ]);
    const entries = entryIds(edges);
    const additions = [...db.getVertices().values()]
      .filter(({ id }) => !reserved.has(id))
      .flatMap((vertex) => flowStyle(vertex, entries.has(vertex.id)));
    if (!additions.length) return source;
    const styled = [source, ...additions].join('\n');
    const { maxTextSize } = mermaid.mermaidAPI.getSiteConfig();
    return maxTextSize && styled.length > maxTextSize ? source : styled;
  } catch {
    return source;
  }
}

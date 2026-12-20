const styles = `
:root { color-scheme: light; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #242c29; background: #f6f5f1; }
* { box-sizing: border-box; }
body { margin: 0; padding: clamp(16px, 4vw, 48px); }
main { max-width: 960px; margin: auto; padding: clamp(20px, 4vw, 48px); background: white; border: 1px solid #d9ded6; border-radius: 12px; font-size: 16px; line-height: 1.85; overflow-wrap: anywhere; }
main > :first-child { margin-top: 0; }
h1 { font-size: clamp(26px, 5vw, 36px); line-height: 1.3; }
h2 { margin-top: 36px; font-size: 25px; line-height: 1.4; }
h3 { margin-top: 28px; font-size: 20px; }
a { color: #2d654a; text-underline-offset: 3px; }
pre { padding: 14px 16px; background: #f7f9f9; color: #243840; border: 1px solid #dfe6e2; border-radius: 10px; overflow-x: auto; font-size: 13.5px; line-height: 1.7; tab-size: 4; }
pre.code-wrap { white-space: pre-wrap; overflow-wrap: anywhere; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-variant-ligatures: none; }
:not(pre) > code { padding: 2px 5px; color: #135a49; background: #edf4f1; border-radius: 4px; box-decoration-break: clone; }
img, svg { max-width: 100%; height: auto; }
.math-formula { font-size: 1.1em; }
.math-formula:has(math[display="block"]) { display: block; overflow-x: auto; padding: 12px 0; }
.document-image { display: block; }
.diagram-frame { margin-block: 20px; break-inside: avoid; }
.diagram-rendered > :is(svg, .d2-diagram) { display: block; margin-inline: auto; }
@media screen {
  .diagram-rendered { overflow-x: auto; scrollbar-width: thin; }
  .diagram-rendered > :is(svg, .d2-diagram) { min-width: var(--diagram-min-width); }
}
.markdown-table { overflow-x: auto; margin: 16px 0; }
table { width: 100%; border-collapse: collapse; font-size: 14px; line-height: 1.65; }
th, td { min-width: 8em; padding: 10px 14px; border: 1px solid #dfe6e2; vertical-align: top; }
th:not([align]) { text-align: left; }
th { background: #eef4f2; color: #314f47; }
blockquote { margin-left: 0; padding-left: 20px; border-left: 3px solid #2d654a; color: #5f6d63; }
hr { border: 0; border-top: 1px solid #d9ded6; }
.hljs-comment { color: #61716e; }
.hljs-keyword, .hljs-type, .hljs-selector-tag, .hljs-meta, .hljs-doctag { color: #784497; }
.hljs-string, .hljs-regexp, .hljs-addition, .hljs-quote, .hljs-bullet { color: #087058; }
.hljs-number, .hljs-literal, .hljs-built_in, .hljs-symbol, .hljs-variable, .hljs-deletion { color: #a04916; }
.hljs-title, .hljs-attr, .hljs-attribute, .hljs-name, .hljs-section, .hljs-selector-class { color: #1d5c9f; }
.export-layout { display: grid; grid-template-columns: minmax(0, 960px); justify-content: center; gap: 20px; }
.export-layout > main { width: 100%; margin: 0; }
.export-outline { --line: #d9ded6; --muted: #5f6d63; --accent: #2d654a; padding-block: 14px; overflow: auto; scrollbar-width: thin; }
main :target { scroll-margin-top: 16px; }
@media screen and (min-width: 800px) {
  .export-layout { grid-template-columns: minmax(0, 960px) 220px; }
  .export-outline { position: sticky; top: 16px; max-height: calc(100dvh - 32px); align-self: start; }
}
@media screen and (max-width: 799px) {
  .export-outline { grid-row: 1; max-height: 35vh; }
}
@media print { .export-layout { display: block; } .export-outline { display: none; } }
[hidden] { display: none !important; }
@media print { :root { background: white; } body, main { padding: 0; } main { max-width: none; border: 0; } pre, .markdown-table { overflow: visible; } pre { white-space: pre-wrap; overflow-wrap: anywhere; } table { table-layout: fixed; } th, td { min-width: 0; padding: 6px; } tr, img, .mermaid { break-inside: avoid; } }
`;

/** content must be sanitized rendered markup with all resources already embedded. */
export function htmlPage(
  title: string,
  content: string,
  outline?: { markup: string; styles: string },
) {
  const escapedTitle = title.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!,
  );
  const body = outline
    ? `<div class="export-layout"><main>${content}</main>${outline.markup}</div>`
    : `<main>${content}</main>`;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${escapedTitle}</title>
<style>${styles}${outline?.styles ?? ''}</style>
</head>
<body>${body}</body>
</html>`;
}

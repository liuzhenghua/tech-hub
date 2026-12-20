import DOMPurify from 'dompurify';

/** Keep only the rendered content when exporting HTML or copying rich text. */
export function cloneMarkdownContent(root: HTMLElement) {
  const content = root.cloneNode(true) as HTMLElement;
  content
    .querySelectorAll('.diagram-toolbar, .diagram-source')
    .forEach((node) => node.remove());
  for (const pre of content.querySelectorAll(
    '.code-block > .code-toolbar + pre',
  )) {
    pre.removeAttribute('tabindex');
    pre.parentElement!.replaceWith(pre);
  }
  for (const table of content.querySelectorAll('.markdown-table'))
    table.removeAttribute('tabindex');
  return content;
}

export function sanitizeExportMarkup(content: string) {
  return DOMPurify.sanitize(content, {
    ADD_TAGS: ['foreignObject'],
    // Mermaid flowchart labels are HTML children inside SVG foreignObject elements.
    HTML_INTEGRATION_POINTS: { foreignobject: true, 'annotation-xml': true },
    FORBID_TAGS: [
      'script',
      'iframe',
      'object',
      'embed',
      'link',
      'meta',
      'base',
      'form',
      'input',
      'button',
      'video',
      'audio',
      'source',
    ],
    FORBID_ATTR: ['srcset'],
  });
}

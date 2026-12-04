import DOMPurify from 'dompurify';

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

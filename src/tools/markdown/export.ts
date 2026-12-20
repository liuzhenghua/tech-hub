import { htmlPage } from '../../documents/html-page';
import { sanitizeExportMarkup } from '../../export-markup';
import { offlineMath } from '../../math';
import outlineStyles from '../../page-outline.css?raw';

import { populateOutline } from './outline';

function addOutline(content: HTMLElement) {
  const idCounts = new Map<string, number>();
  for (const node of content.querySelectorAll('[id]')) {
    idCounts.set(node.id, (idCounts.get(node.id) ?? 0) + 1);
  }
  const outline = document.createElement('nav');
  outline.className = 'page-outline export-outline';
  outline.setAttribute('aria-label', '本页目录');
  let nextId = 1;
  populateOutline(outline, content, (heading) => {
    if (!heading.id || idCounts.get(heading.id) !== 1) {
      while (idCounts.has(`section-${nextId}`)) nextId++;
      heading.id = `section-${nextId++}`;
    }
    const link = document.createElement('a');
    link.href = '#' + encodeURIComponent(heading.id);
    return link;
  });
  return outline.hidden ? '' : outline.outerHTML;
}

function exportHtml(preview: HTMLElement, title: string) {
  const content = preview.cloneNode(true) as HTMLElement;
  content
    .querySelectorAll(
      '.diagram-toolbar, .diagram-source, .copy-code, .wrap-code',
    )
    .forEach((node) => node.remove());
  content
    .querySelectorAll('.diagram-frame [data-source]')
    .forEach((diagram) => {
      diagram.removeAttribute('data-source');
    });
  content.querySelectorAll('img').forEach((image) => {
    // Only D2 images generated locally can travel with this offline preview.
    if (
      image.matches('.diagram-frame > .diagram-rendered > .d2-diagram') &&
      image.getAttribute('src')?.startsWith('data:image/svg+xml;base64,')
    )
      return;
    image.replaceWith(
      document.createTextNode(
        image.alt ? `[图片未收录：${image.alt}]` : '[图片未收录]',
      ),
    );
  });
  offlineMath(content);
  content.innerHTML = sanitizeExportMarkup(content.innerHTML);
  const outline = addOutline(content);
  return htmlPage(
    title,
    content.innerHTML,
    outline ? { markup: outline, styles: outlineStyles } : undefined,
  );
}

export function mountMarkdownExport(root: HTMLElement) {
  const format = root.querySelector<HTMLSelectElement>('#markdown-export')!;
  const input = root.querySelector<HTMLTextAreaElement>('#input')!;
  const preview = root.querySelector<HTMLElement>('#markdown-preview')!;
  const events = new AbortController();

  format.addEventListener(
    'change',
    () => {
      const selected = format.value;
      format.value = '';
      const title =
        preview.querySelector('h1')?.textContent.trim() || 'Markdown';
      if (selected === 'pdf') {
        const previousTitle = document.title;
        document.title = title;
        try {
          window.print();
        } finally {
          document.title = previousTitle;
        }
        return;
      }

      const html = selected === 'html';
      const url = URL.createObjectURL(
        new Blob([html ? exportHtml(preview, title) : input.value], {
          type: html
            ? 'text/html;charset=utf-8'
            : 'text/markdown;charset=utf-8',
        }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'markdown.' + selected;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    { signal: events.signal },
  );

  return () => events.abort();
}

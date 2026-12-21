import { markdownFragment, renderDiagrams } from '../markdown';
import { enhanceMarkdownBlocks } from '../components/markdown-blocks';
import { resolvePath } from './paths';
import { isDocumentPath } from '../document-paths';
import { extractPreview } from './preview';
import { parseFrontMatter } from './front-matter';
import type { DocumentSession } from './session';
import { documentLoading } from '../components/document-loading';
import { prepareDocumentImages } from './images';
import { mountReaderOutline } from './reader-outline';

export interface ReaderElements {
  body: HTMLElement;
  outline: HTMLDetailsElement;
}
export function createReader(
  elements: ReaderElements,
  session: DocumentSession,
  status: (text: string, duration?: number) => void,
  open: (path: string, anchor?: string) => void,
  onTitle: (title: string) => void,
  onClear: () => void,
) {
  let generation = 0;
  let blocks: AbortController | undefined;
  let loaded: { path: string; markdown: string } | null = null;
  const sourceButtons = document.querySelectorAll<HTMLButtonElement>(
    '#copy-markdown,#copy-path,#export-markdown',
  );
  const remainingButtons = document.querySelectorAll<HTMLButtonElement>(
    '#export-html,#export-bundle,#export-pdf',
  );
  let images: ReturnType<typeof prepareDocumentImages> | undefined;
  let unmountOutline: ReturnType<typeof mountReaderOutline>;

  function assignHeadingIds() {
    const ids = new Map<string, number>();
    for (const heading of elements.body.querySelectorAll<HTMLElement>(
      'h1,h2,h3,h4,h5,h6',
    )) {
      const base = heading.textContent
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_\-\s]/gu, '')
        .replace(/ /g, '-');
      const n = ids.get(base) || 0;
      ids.set(base, n + 1);
      heading.id = base + (n ? `-${n}` : '');
    }
  }

  function prepareLinks(fragment: DocumentFragment, path: string) {
    for (const node of fragment.querySelectorAll<HTMLAnchorElement>(
      'a[href]',
    )) {
      const href = node.getAttribute('href')!;
      if (/^https?:\/\//i.test(href)) {
        node.target = '_blank';
        node.rel = 'noopener noreferrer';
      } else if (href.startsWith('#')) {
        node.onclick = (event) => {
          event.preventDefault();
          elements.body
            .querySelector(
              `[id="${CSS.escape(decodeURIComponent(href.slice(1)))}"]`,
            )
            ?.scrollIntoView();
        };
      } else if (!/^[a-z][a-z\d+.-]*:/i.test(href) && !href.startsWith('//')) {
        node.href = '#';
        node.onclick = (event) => {
          event.preventDefault();
          const [relative, hash = ''] = href.split('#');
          const resolved = resolvePath(path, decodeURIComponent(relative));
          if (isDocumentPath(resolved, session.config.docsDir ?? 'docs'))
            open(resolved, hash);
          else
            status(
              '链接位于文档目录外或不是 Markdown 文件，请在 GitHub 查看。',
            );
        };
      } else node.removeAttribute('href');
    }
  }

  function clear() {
    loaded = null;
    onClear();
    for (const button of [...sourceButtons, ...remainingButtons])
      button.disabled = true;
    generation++;
    blocks?.abort();
    blocks = undefined;
    images?.dispose();
    images = undefined;
    unmountOutline?.();
    unmountOutline = undefined;
    elements.body.replaceChildren();
    elements.body.removeAttribute('aria-busy');
  }
  async function show(path: string, anchor = '') {
    clear();
    // Reset before loading so the previous document's scroll position is not reused.
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const id = generation;
    status('');
    const loading = documentLoading('reader');
    elements.body.setAttribute('aria-busy', 'true');
    elements.body.append(loading);
    try {
      const markdown = await session.read(path);
      if (id !== generation) return;
      loaded = { path, markdown };
      sourceButtons.forEach((button) => {
        button.disabled = false;
      });
      const metadata = parseFrontMatter(markdown);
      const fragment = markdownFragment(metadata.body);
      images = prepareDocumentImages(
        fragment,
        path,
        () => session.source,
        () => id === generation,
      );
      prepareLinks(fragment, path);
      elements.body.replaceChildren(fragment);
      onTitle(
        metadata.title ||
          elements.body.querySelector('h1')?.textContent?.trim() ||
          path.split('/').pop()!.replace(/\.md$/i, ''),
      );
      const imageLoading = images.load();
      blocks = new AbortController();
      enhanceMarkdownBlocks(elements.body, status, blocks.signal);
      assignHeadingIds();
      unmountOutline = mountReaderOutline(elements.outline, elements.body);
      session.record(path, markdown, extractPreview(markdown));
      session.recordReading(path);
      await renderDiagrams(elements.body, status, () => id === generation);
      await imageLoading;
      if (id !== generation) return;
      remainingButtons.forEach((button) => {
        button.disabled = false;
      });
      if (anchor)
        elements.body
          .querySelector(`[id="${CSS.escape(anchor)}"]`)
          ?.scrollIntoView();
    } catch (error) {
      if (id === generation)
        status(error instanceof Error ? error.message : String(error));
    } finally {
      loading.remove();
      if (id === generation) elements.body.removeAttribute('aria-busy');
    }
  }
  return { show, clear, snapshot: () => loaded, dispose: clear };
}

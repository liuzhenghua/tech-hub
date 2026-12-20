import { mathMarkdown } from './math-markdown';
import { renderMath } from './math';
import DOMPurify from 'dompurify';
import { enhanceMarkdownBlocks } from './components/markdown-blocks';
import './components/markdown-blocks.css';
import { enhanceDiagrams } from './diagrams';
import { configureMermaid, flowchartSource } from './mermaid';
import { alignFlowchartBranches } from './mermaid-routes';
import { renderD2 } from './d2';
export function markdownFragment(markdown: string) {
  const fragment = DOMPurify.sanitize(
    mathMarkdown.parse(markdown, { async: false }),
    {
      RETURN_DOM_FRAGMENT: true,
      FORBID_TAGS: [
        'style',
        'iframe',
        'form',
        'input',
        'video',
        'audio',
        'source',
        'svg',
        'math',
        'link',
        'object',
        'embed',
        'picture',
      ],
      FORBID_ATTR: ['style', 'srcset'],
    },
  );
  renderMath(fragment);
  return fragment;
}
export async function renderMarkdown(
  root: HTMLElement,
  markdown: string,
  status: (message: string) => void,
  signal: AbortSignal,
) {
  const fragment = markdownFragment(markdown);
  fragment.querySelectorAll('img').forEach((img) => img.removeAttribute('src'));
  root.replaceChildren(fragment);
  enhanceMarkdownBlocks(root, status, signal);
  await renderDiagrams(root, status, () => !signal.aborted);
}
export async function renderDiagrams(
  root: HTMLElement,
  status: (message: string) => void,
  isCurrent: () => boolean = () => true,
) {
  const results = await Promise.allSettled([
    renderMermaid(root, isCurrent),
    renderD2(root, status, isCurrent),
  ]);
  if (isCurrent()) enhanceDiagrams(root, status);
  if (isCurrent() && results.some(({ status }) => status === 'rejected'))
    status('部分图表无法渲染，请检查图表源码后重试。');
}

async function renderMermaid(root: HTMLElement, isCurrent: () => boolean) {
  const nodes = [];
  for (const code of root.querySelectorAll('code.language-mermaid')) {
    const node = document.createElement('div');
    node.className = 'mermaid';
    node.dataset.source = code.textContent;
    node.textContent = code.textContent;
    code.parentElement!.replaceWith(node);
    nodes.push(node);
  }
  if (nodes.length) {
    const { default: mermaid } = await import('mermaid');
    if (!isCurrent()) return;
    configureMermaid(mermaid);
    for (const node of nodes) {
      node.textContent = await flowchartSource(
        mermaid,
        node.dataset.source || '',
      );
    }
    if (!isCurrent()) return;
    await mermaid.run({ nodes });
    if (isCurrent()) nodes.forEach(alignFlowchartBranches);
  }
}

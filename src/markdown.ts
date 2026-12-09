import { createCopyFeedback } from './copy-feedback';
import { mathMarkdown } from './math-markdown';
import { renderMath } from './math';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';
import 'highlight.js/styles/github.css';
import { compactFlowchartSource, enhanceDiagrams } from './diagrams';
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
export function enhanceCodeBlocks(
  root: HTMLElement,
  status: (message: string) => void = () => {},
) {
  const copyFeedback = createCopyFeedback();
  for (const pre of root.querySelectorAll('pre')) {
    const code = pre.querySelector('code');
    if (!code || code.classList.contains('language-mermaid')) continue;
    const language = [...code.classList]
      .find((name) => name.startsWith('language-'))
      ?.slice(9);
    // Unknown languages remain readable plain text; avoid expensive auto-detection.
    if (language && hljs.getLanguage(language)) hljs.highlightElement(code);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-code';
    const copyIcon =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';
    button.innerHTML = copyIcon;
    button.title = '复制代码';
    button.setAttribute('aria-label', '复制代码');
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(code.textContent);
        if (root.contains(button)) copyFeedback.show(button);
      } catch {
        button.setAttribute('aria-label', '复制失败');
        status('浏览器未允许复制，请选中代码后手动复制。');
      }
    };
    const wrapButton = document.createElement('button');
    wrapButton.type = 'button';
    wrapButton.className = 'wrap-code';
    wrapButton.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 5h18M3 10h13a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M3 15h4"/></svg>';
    wrapButton.title = '自动换行';
    wrapButton.setAttribute('aria-label', '自动换行');
    wrapButton.setAttribute('aria-pressed', 'false');
    wrapButton.onclick = () => {
      const wrapped = pre.classList.toggle('code-wrap');
      wrapButton.setAttribute('aria-pressed', String(wrapped));
    };
    pre.append(wrapButton, button);
  }
}
export async function renderMarkdown(
  root: HTMLElement,
  markdown: string,
  status: (message: string) => void = () => {},
) {
  const fragment = markdownFragment(markdown);
  fragment.querySelectorAll('img').forEach((img) => img.removeAttribute('src'));
  root.replaceChildren(fragment);
  enhanceCodeBlocks(root, status);
  await renderDiagrams(root, status);
}
export async function renderDiagrams(
  root: HTMLElement,
  status: (message: string) => void,
  isCurrent: () => boolean = () => true,
) {
  const results = await Promise.allSettled([
    renderMermaid(root, status, isCurrent),
    renderD2(root, status, isCurrent),
  ]);
  if (isCurrent() && results.some(({ status }) => status === 'rejected'))
    status('部分图表无法渲染，请检查图表源码后重试。');
}

async function renderMermaid(
  root: HTMLElement,
  status: (message: string) => void,
  isCurrent: () => boolean,
) {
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
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'neutral',
      themeVariables: { fontSize: '14px' },
      themeCSS: `
        .node:is([aria-roledescription^="flowchart"] *) > :is(rect, polygon, circle, ellipse, path) {
          filter: none;
        }
        .node:is([aria-roledescription^="flowchart"] *).default > rect.basic {
          rx: 8px;
          ry: 8px;
        }
        .node.compactDecision:is([aria-roledescription^="flowchart"] *) > rect {
          fill: #f7f8f5;
          stroke: #909b91;
          stroke-dasharray: 4 3;
        }
      `,
      flowchart: {
        wrappingWidth: 250,
        minNodeWidth: 0,
        padding: 6,
        nodeSpacing: 24,
        rankSpacing: 18,
      },
    });
    for (const node of nodes) {
      node.textContent = await compactFlowchartSource(
        mermaid,
        node.dataset.source || '',
      );
    }
    if (!isCurrent()) return;
    await mermaid.run({ nodes });
    if (isCurrent()) enhanceDiagrams(root, status);
  }
}

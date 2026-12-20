import hljs from 'highlight.js/lib/common';

const icons = {
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  wrap: 'M3 5h18M3 10h13a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M3 15h4',
  check: 'm5 12 4 4L19 6',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  terminal: 'm4 6 6 6-6 6m9 0h7',
};

function icon(name: keyof typeof icons) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[name]);
  svg.append(path);
  return svg;
}

export function languageLabel(language: string) {
  if (!language) return '代码';
  if (/^(text|txt|plaintext|plain)$/.test(language)) return '纯文本';
  if (language === 'sh') return 'Shell';
  if (language === 'zsh') return 'Zsh';
  if (/^(?:ini|toml|html|xml)$/.test(language)) return language.toUpperCase();
  return hljs.getLanguage(language)?.name || language;
}

function action(name: 'copy' | 'wrap', label: string, title: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = name + '-code';
  button.title = title;
  button.setAttribute('aria-label', title);
  const text = document.createElement('span');
  text.textContent = label;
  button.append(icon(name), text);
  return button;
}

function copyAction(
  code: HTMLElement,
  status: (message: string) => void,
  signal: AbortSignal,
) {
  const button = action('copy', '复制', '复制代码');
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  function showCopied(copied: boolean) {
    button.classList.toggle('copied', copied);
    button.firstElementChild!.replaceWith(icon(copied ? 'check' : 'copy'));
    button.lastElementChild!.textContent = copied ? '已复制' : '复制';
    button.title = copied ? '已复制代码' : '复制代码';
    button.setAttribute('aria-label', button.title);
  }
  button.onclick = async () => {
    if (pending || signal.aborted) return;
    pending = true;
    try {
      await navigator.clipboard.writeText(code.textContent);
      if (signal.aborted || !button.isConnected) return;
      clearTimeout(timer);
      showCopied(true);
      timer = setTimeout(() => showCopied(false), 1600);
    } catch {
      if (signal.aborted || !button.isConnected) return;
      clearTimeout(timer);
      showCopied(false);
      status('浏览器未允许复制，请选中代码后手动复制。');
    } finally {
      pending = false;
    }
  };
  return button;
}

// Single commands can share a row with the copy button if the entire line fits.
export function codeLayout(
  width: number,
  content: number,
  single: boolean,
  wrapped: boolean,
) {
  return {
    compact: single && !wrapped && content + 44 <= width,
    scrollable: !wrapped && content > width,
  };
}

function updateCodeLayout(pre: HTMLPreElement) {
  if (!pre.clientWidth) return;
  const block = pre.parentElement!;
  const wrap = block.querySelector<HTMLButtonElement>('.wrap-code')!;
  const wrapped = pre.classList.contains('code-wrap');
  const inset = parseFloat(getComputedStyle(pre).paddingInlineStart);
  const { compact, scrollable } = codeLayout(
    pre.clientWidth - 2 * inset,
    pre.querySelector('code')!.scrollWidth,
    block.classList.contains('code-single'),
    wrapped,
  );
  block.classList.toggle('code-compact', compact);
  wrap.hidden = !wrapped && !scrollable;
  pre.tabIndex = scrollable ? 0 : -1;
}

function mountCode(
  pre: HTMLPreElement,
  code: HTMLElement,
  status: (message: string) => void,
  signal: AbortSignal,
) {
  const language =
    [...code.classList]
      .find((name) => name.startsWith('language-'))
      ?.slice(9)
      .toLowerCase() || '';
  if (language && hljs.getLanguage(language)) hljs.highlightElement(code);
  const block = document.createElement('div');
  block.className = 'code-block';
  const single = !code.textContent.replace(/\r?\n$/, '').includes('\n');
  block.classList.toggle('code-single', single);
  const bar = document.createElement('div');
  bar.className = 'code-toolbar';
  const label = document.createElement('span');
  label.className = 'code-language';
  label.append(
    icon(
      /^(bash|sh|shell|zsh|console|powershell)$/.test(language)
        ? 'terminal'
        : 'code',
    ),
    languageLabel(language),
  );
  const wrap = action('wrap', '换行', '自动换行');
  wrap.setAttribute('aria-pressed', 'false');
  wrap.onclick = () => {
    const wrapped = pre.classList.toggle('code-wrap');
    wrap.setAttribute('aria-pressed', String(wrapped));
    wrap.title = wrapped ? '取消自动换行' : '自动换行';
    updateCodeLayout(pre);
  };
  bar.append(label, wrap, copyAction(code, status, signal));
  pre.replaceWith(block);
  block.append(bar, pre);
}

export function enhanceMarkdownBlocks(
  root: HTMLElement,
  status: (message: string) => void,
  signal: AbortSignal,
) {
  const observer = new ResizeObserver((entries) => {
    if (signal.aborted) return;
    for (const { target } of entries) {
      if (target instanceof HTMLPreElement) updateCodeLayout(target);
      else if (target instanceof HTMLElement)
        target.tabIndex = target.scrollWidth > target.clientWidth ? 0 : -1;
    }
  });
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  for (const pre of root.querySelectorAll('pre')) {
    const code = pre.querySelector<HTMLElement>(':scope > code');
    if (!code || code.matches('.language-mermaid, .language-d2')) continue;
    mountCode(pre, code, status, signal);
    observer.observe(pre, { box: 'border-box' });
  }
  for (const table of root.querySelectorAll('table')) {
    const scroll = document.createElement('div');
    scroll.className = 'markdown-table';
    table.replaceWith(scroll);
    scroll.append(table);
    observer.observe(scroll);
  }
}

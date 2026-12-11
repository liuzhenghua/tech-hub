import { mountHtmlExport } from './html-export';

/** Copy/export the loaded source or print the already rendered document. */
export function mountDocumentExport(
  snapshot: () => { path: string; markdown: string } | null,
  status: (text: string, duration?: number) => void,
): () => void {
  const menu = document.querySelector<HTMLDetailsElement>('#document-export')!;
  const events = new AbortController();
  const disposeHtmlExport = mountHtmlExport(snapshot, status);
  const copyMenu =
    document.querySelector<HTMLDetailsElement>('#document-copy')!;
  for (const [id, field, message] of [
    ['copy-markdown', 'markdown', '已复制 Markdown 全文。'],
    ['copy-path', 'path', '已复制文档路径。'],
  ] as const) {
    document.getElementById(id)!.addEventListener(
      'click',
      async () => {
        const current = snapshot();
        if (!current) return;
        copyMenu.querySelector('summary')?.focus();
        copyMenu.open = false;
        try {
          await navigator.clipboard.writeText(current[field]);
          if (!events.signal.aborted && snapshot() === current)
            status(message, 2000);
        } catch {
          if (!events.signal.aborted && snapshot() === current)
            status('复制失败，请允许剪贴板访问后重试。', 4000);
        }
      },
      { signal: events.signal },
    );
  }
  document.getElementById('export-markdown')!.addEventListener(
    'click',
    () => {
      const current = snapshot();
      if (!current) return;
      const url = URL.createObjectURL(
        new Blob([current.markdown], { type: 'text/markdown;charset=utf-8' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = current.path.split('/').pop() || 'document.md';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      menu.open = false;
      status('已导出 Markdown 文件。');
    },
    { signal: events.signal },
  );
  document.getElementById('export-pdf')!.addEventListener(
    'click',
    () => {
      const current = snapshot();
      if (!current) return;
      menu.open = false;
      const title = document.title;
      document.title =
        document.querySelector('#document h1')?.textContent ||
        current.path.split('/').pop()!.replace(/\.md$/i, '');
      try {
        window.print();
      } finally {
        document.title = title;
      }
    },
    { signal: events.signal },
  );
  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Node)) return;
      for (const details of [copyMenu, menu]) {
        if (!details.contains(event.target)) details.open = false;
      }
    },
    { signal: events.signal },
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return;
      for (const details of [copyMenu, menu]) {
        if (!details.open) continue;
        if (details.contains(document.activeElement))
          details.querySelector('summary')?.focus();
        details.open = false;
      }
    },
    { signal: events.signal },
  );
  return () => {
    events.abort();
    disposeHtmlExport();
  };
}

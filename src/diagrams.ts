import DOMPurify from 'dompurify';

function updateReferences(node: Element, ids: Map<string, string>) {
  for (const attribute of node.attributes) {
    const { name, value } = attribute;
    if ((name === 'href' || name === 'xlink:href') && value.startsWith('#')) {
      const id = ids.get(value.slice(1));
      if (id) attribute.value = '#' + id;
    } else if (name === 'aria-labelledby' || name === 'aria-describedby') {
      attribute.value = value.replace(/\S+/g, (id) => ids.get(id) ?? id);
    } else if (value.includes('url(')) {
      attribute.value = value.replace(
        /url\(["']?#([^"')]+)["']?\)/g,
        (ref, id: string) => (ids.has(id) ? `url(#${ids.get(id)})` : ref),
      );
    }
  }
}

// Freeze computed presentation before moving SVG outside Mermaid's scoped container.
function presentationClone(svg: SVGSVGElement) {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const source = [svg, ...svg.querySelectorAll<SVGElement>('*')];
  const target = [clone, ...clone.querySelectorAll<SVGElement>('*')];
  const properties = [
    'fill',
    'fill-opacity',
    'stroke',
    'stroke-width',
    'stroke-opacity',
    'stroke-dasharray',
    'stroke-linecap',
    'stroke-linejoin',
    'rx',
    'ry',
    'opacity',
    'color',
    'font-family',
    'font-size',
    'font-weight',
    'font-style',
    'line-height',
    'text-align',
    'dominant-baseline',
    'text-anchor',
    'background-color',
    'white-space',
  ];
  for (let i = 0; i < source.length; i++) {
    const style = getComputedStyle(source[i]);
    if (source[i].localName === 'p') target[i].style.margin = style.margin;
    for (const property of properties)
      target[i].style.setProperty(property, style.getPropertyValue(property));
  }
  // Keep marker references local while avoiding duplicate IDs in the document.
  const suffix = '-' + crypto.randomUUID();
  const ids = new Map<string, string>();
  for (const node of target) if (node.id) ids.set(node.id, node.id + suffix);
  for (const node of target) {
    if (node.id) node.id = ids.get(node.id)!;
    updateReferences(node, ids);
  }
  clone.querySelectorAll('style').forEach((node) => node.remove());
  return clone;
}
function svgBlob(svg: SVGSVGElement) {
  const clone = presentationClone(svg);
  const box = svg.viewBox.baseVal;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute(
    'width',
    String(box.width || svg.getBoundingClientRect().width),
  );
  clone.setAttribute(
    'height',
    String(box.height || svg.getBoundingClientRect().height),
  );
  clone.style.maxWidth = 'none';
  return new Blob([new XMLSerializer().serializeToString(clone)], {
    type: 'image/svg+xml;charset=utf-8',
  });
}
async function pngBlob(diagram: SVGSVGElement | HTMLImageElement) {
  // A data URL keeps Mermaid's SVG foreignObject labels readable by the canvas.
  const url =
    diagram instanceof SVGSVGElement
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await svgBlob(diagram).text())}`
      : diagram.src;
  const image = new Image();
  image.src = url;
  await image.decode();
  const ratio = Math.min(2, 4096 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * ratio));
  canvas.height = Math.max(1, Math.round(image.height * ratio));
  const context = canvas.getContext('2d');
  if (!context) throw Error('当前浏览器无法创建图片画布');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('无法生成图片'))),
      'image/png',
    ),
  );
}

async function download(diagram: SVGSVGElement | HTMLImageElement) {
  const blob =
    diagram instanceof SVGSVGElement
      ? svgBlob(diagram)
      : new Blob(
          [
            DOMPurify.sanitize(await (await fetch(diagram.src)).text(), {
              USE_PROFILES: { svg: true, svgFilters: true },
            }),
          ],
          { type: 'image/svg+xml;charset=utf-8' },
        );
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'diagram.svg';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function enlarge(graphic: SVGSVGElement | HTMLImageElement) {
  const dialog = document.createElement('dialog');
  dialog.className = 'diagram-dialog';
  dialog.setAttribute('aria-label', '图表预览');
  const bar = document.createElement('div');
  bar.className = 'diagram-dialog-toolbar';
  const label = document.createElement('strong');
  label.textContent = '图表预览';
  bar.append(label);
  const viewport = document.createElement('div');
  viewport.className = 'diagram-viewport';
  const image = document.createElement('div');
  image.className = 'diagram-stage';
  viewport.append(image);
  let scale = 1,
    x = 0,
    y = 0,
    pointer: { x: number; y: number } | null = null;
  const update = () => {
    image.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };
  const zoom = (factor: number) => {
    scale = Math.min(5, Math.max(0.25, scale * factor));
    update();
  };
  for (const [name, action] of [
    ['缩小', () => zoom(1 / 1.25)],
    ['放大', () => zoom(1.25)],
    [
      '重置',
      () => {
        scale = 1;
        x = y = 0;
        update();
      },
    ],
    ['关闭', () => dialog.close()],
  ] as Array<[string, () => void]>) {
    const button = document.createElement('button');
    button.textContent = name;
    button.onclick = action;
    bar.append(button);
  }
  viewport.onwheel = (event) => {
    event.preventDefault();
    zoom(event.deltaY < 0 ? 1.1 : 1 / 1.1);
  };
  viewport.onpointerdown = (event) => {
    if (event.target instanceof Element && event.target.closest('a')) return;
    pointer = { x: event.clientX - x, y: event.clientY - y };
    viewport.setPointerCapture(event.pointerId);
  };
  viewport.onpointermove = (event) => {
    if (pointer) {
      x = event.clientX - pointer.x;
      y = event.clientY - pointer.y;
      update();
    }
  };
  viewport.onpointerup = viewport.onpointercancel = () => {
    pointer = null;
  };
  dialog.append(bar, viewport);
  document.body.append(dialog);
  const previous = document.activeElement;
  dialog.onclose = () => {
    dialog.remove();
    if (previous instanceof HTMLElement) previous.focus();
  };
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.showModal();
  if (graphic instanceof HTMLImageElement) {
    image.append(graphic.cloneNode());
    return;
  }
  const preview = presentationClone(graphic);
  preview.style.maxWidth = 'none';
  preview.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  image.append(preview);
}
function sourceToggle(
  frame: HTMLElement,
  source: string,
  copyButton: HTMLButtonElement,
) {
  const panel = document.createElement('pre');
  panel.id = 'diagram-source-' + crypto.randomUUID();
  panel.className = 'diagram-source';
  panel.hidden = true;
  panel.tabIndex = 0;
  panel.setAttribute('aria-label', '图表源码');
  const code = document.createElement('code');
  code.textContent = source;
  panel.append(code);
  frame.append(panel);

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.innerHTML =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18"/></svg>';
  toggle.title = '查看源码';
  toggle.setAttribute('aria-label', '源码模式');
  toggle.setAttribute('aria-pressed', 'false');
  toggle.setAttribute('aria-controls', panel.id);
  toggle.onclick = () => {
    const showSource = panel.hidden === true;
    panel.hidden = !showSource;
    frame.classList.toggle('diagram-source-active', showSource);
    toggle.title = showSource ? '查看渲染图' : '查看源码';
    toggle.setAttribute('aria-pressed', String(showSource));
    copyButton.title = showSource ? '复制源码' : '复制图片';
    copyButton.setAttribute('aria-label', copyButton.title);
  };
  return toggle;
}

function diagramFrame(
  diagram: HTMLElement,
  graphic: HTMLImageElement | SVGSVGElement,
) {
  const frame = document.createElement('div');
  frame.className = 'diagram-frame';
  diagram.replaceWith(frame);
  // Mermaid already wraps its SVG. Give D2 the same scrollable surface.
  let surface = diagram;
  let width: number;
  if (graphic instanceof HTMLImageElement) {
    surface = document.createElement('div');
    surface.append(graphic);
    width = graphic.naturalWidth;
  } else {
    width = graphic.viewBox.baseVal.width;
  }
  surface.classList.add('diagram-rendered');
  // Keep 15px labels legible at 12px or larger, including offline.
  surface.style.setProperty(
    '--diagram-min-width',
    `${Math.round(width * 0.8)}px`,
  );
  frame.append(surface);
  return frame;
}

export function enhanceDiagrams(
  root: HTMLElement,
  status: (message: string, duration?: number) => void,
) {
  for (const diagram of root.querySelectorAll<HTMLElement>(
    '.mermaid, img.d2-diagram',
  )) {
    const graphic =
      diagram instanceof HTMLImageElement
        ? diagram
        : diagram.querySelector('svg');
    if (!graphic || diagram.closest('.diagram-frame')) continue;
    const frame = diagramFrame(diagram, graphic);
    const source = diagram.dataset.source || '';
    const toolbar = document.createElement('div');
    toolbar.className = 'diagram-toolbar';
    const action = (
      name: string,
      handler: () => void | Promise<void>,
      success?: string,
    ) => {
      const button = document.createElement('button');
      const paths = name.includes('放大')
        ? '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M3 3l6 6m12-6-6 6M3 21l6-6m12 6-6-6"/>'
        : '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>';
      if (name === '复制图片' || name.includes('放大'))
        button.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">${paths}</svg>`;
      else button.textContent = name;
      button.title = name;
      button.setAttribute('aria-label', name);
      button.onclick = async () => {
        try {
          await handler();
          if (!root.contains(button)) return;
          const menu = button.closest('details');
          if (menu) {
            if (document.activeElement === button)
              menu.querySelector('summary')?.focus();
            menu.open = false;
          }
          if (success) status(success);
        } catch (error) {
          if (button.isConnected && root.contains(button))
            status(
              error instanceof Error ? error.message : '图表操作失败，请重试。',
            );
        }
      };
      return button;
    };
    const copyButton = action('复制图片', async () => {
      const sourceMode = frame.classList.contains('diagram-source-active');
      try {
        if (sourceMode) await navigator.clipboard.writeText(source);
        else
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': pngBlob(graphic) }),
          ]);
        if (root.contains(copyButton))
          status(sourceMode ? '已复制图表源码。' : '已复制图表图片。');
      } catch {
        if (root.contains(copyButton))
          status(
            sourceMode
              ? '复制源码失败，请允许剪贴板访问后重试。'
              : '复制图片失败，请允许剪贴板访问，或下载 SVG。',
          );
      }
    });
    toolbar.append(
      sourceToggle(frame, source, copyButton),
      action('⤢ 放大', () => enlarge(graphic)),
      copyButton,
    );
    const more = document.createElement('details');
    more.className = 'diagram-more';
    const summary = document.createElement('summary');
    summary.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
    summary.title = '更多操作';
    summary.setAttribute('aria-label', '更多图表操作');
    more.append(
      summary,
      action('下载 SVG', () => download(graphic), '已开始下载 SVG。'),
    );
    toolbar.append(more);
    frame.prepend(toolbar);
  }
}

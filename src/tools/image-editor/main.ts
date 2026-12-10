import { createToast } from '../../toast';
import { recordUsage } from '../../tool-usage';
import { copyImage } from '../image-shared/clipboard';
import { mountImageInput } from '../image-shared/input';
import { outputName, type Crop } from '../image-shared/model';
import {
  downloadImage,
  element,
  type ImageAsset,
} from '../image-shared/processing';
import {
  colorAt,
  drawEdit,
  estimateBackground,
  exampleImage,
  fonts,
  type Edit,
} from './canvas';
import { createHistory } from './history';
import { mountViewport } from './viewport';

recordUsage('image-text', true);
const root = document.querySelector<HTMLElement>('main')!;
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  element<T>(root, id);
const canvas = $<HTMLCanvasElement>('image');
const context = canvas.getContext('2d')!;
const stage = $('stage');
const outline = $('selection');
const preview = $<HTMLCanvasElement>('text-preview');
const previewContext = preview.getContext('2d')!;
const clearFields = $<HTMLFieldSetElement>('clear-fields');
const addFields = $<HTMLFieldSetElement>('add-fields');
const replacement = $<HTMLInputElement>('replacement');
const font = $<HTMLSelectElement>('font');
for (const [id, [label, family]] of Object.entries(fonts)) {
  const option = new Option(label, id);
  option.style.fontFamily = family;
  font.add(option);
}
const size = $<HTMLInputElement>('size');
const background = $<HTMLInputElement>('background');
const ink = $<HTMLInputElement>('ink');
const sample = $<HTMLButtonElement>('sample');
const redo = $<HTMLButtonElement>('redo');
const undo = $<HTMLButtonElement>('undo');
const copy = $<HTMLButtonElement>('copy');
const download = $<HTMLButtonElement>('download');
const toast = createToast($('status'));
const events = new AbortController();
const { signal } = events;
const history = createHistory<Edit>();
type Point = { x: number; y: number };
let origin: (Point & { pointerId: number }) | null = null;
let selection: Crop | null = null;
let moveStart: Crop | null = null;
let mode: 'clear' | 'text' = 'clear';
let sampling = false;
let copying = false;
let revision = 0;
const input = mountImageInput(root, receive, toast.show);
const view = mountViewport(
  $('viewport'),
  stage,
  canvas,
  {
    zoomIn: $<HTMLButtonElement>('zoom-in'),
    zoomOut: $<HTMLButtonElement>('zoom-out'),
    fit: $<HTMLButtonElement>('fit'),
    level: $<HTMLOutputElement>('zoom-level'),
    select: $<HTMLButtonElement>('select-mode'),
    pan: $<HTMLButtonElement>('pan-mode'),
  },
  signal,
);

function updateHint() {
  $('hint').textContent = view.panning
    ? '拖动查看图片，切回框选即可继续编辑。'
    : sampling
      ? '点击画布上的纯色背景取色，按 Esc 取消。'
      : mode === 'clear'
        ? '框选要清除的内容，边缘留一点背景。'
        : '框选并输入文字后，可拖动预览框，或点一下再用方向键微调。';
}

$('select-mode').addEventListener('click', updateHint, { signal });
$('pan-mode').addEventListener('click', () => setSampling(false), { signal });

function updateButtons() {
  clearFields.disabled = mode !== 'clear' || !selection || !!origin;
  addFields.disabled = mode !== 'text' || !selection || !!origin;
  undo.disabled = !history.canUndo;
  redo.disabled = !history.canRedo;
  copy.disabled = !input.get() || copying;
  download.disabled = !input.get();
}

function setMode(next: typeof mode) {
  mode = next;
  const clear = mode === 'clear';
  $('clear-mode').setAttribute('aria-pressed', String(clear));
  $('add-mode').setAttribute('aria-pressed', String(!clear));
  $('clear-form').hidden = !clear;
  $('add-form').hidden = clear;
  view.select();
  setSampling(false);
  updateButtons();
  updateTextPreview();
  toast.show('');
}

$('clear-mode').addEventListener('click', () => setMode('clear'), { signal });
$('add-mode').addEventListener('click', () => setMode('text'), { signal });

function setSampling(value: boolean) {
  sampling = value;
  sample.setAttribute('aria-pressed', String(value));
  updateHint();
}

function showSelection(area: Crop | null) {
  outline.hidden = !area;
  if (area) {
    outline.style.left = `${(100 * area.x) / canvas.width}%`;
    outline.style.top = `${(100 * area.y) / canvas.height}%`;
    outline.style.width = `${(100 * area.width) / canvas.width}%`;
    outline.style.height = `${(100 * area.height) / canvas.height}%`;
  }
}

function textEdit(area: Crop): Extract<Edit, { kind: 'text' }> {
  return {
    kind: 'text',
    area,
    ink: ink.value,
    size: size.valueAsNumber,
    font: font.value as keyof typeof fonts,
    weight: Number(
      addFields.querySelector<HTMLInputElement>('input[name=weight]:checked')!
        .value,
    ),
    align: addFields.querySelector<HTMLInputElement>(
      'input[name=align]:checked',
    )!.value as CanvasTextAlign,
    text: replacement.value.trim(),
  };
}

function updateTextPreview() {
  const area = selection;
  const visible =
    mode === 'text' && area && size.validity.valid && replacement.value.trim();
  stage.classList.toggle('positioning-text', Boolean(visible));
  preview.hidden = !visible;
  outline.tabIndex = visible ? 0 : -1;
  if (!visible || !area) {
    preview.width = 0;
    preview.height = 0;
    return;
  }
  preview.width = area.width;
  preview.height = area.height;
  drawEdit(previewContext, textEdit({ ...area, x: 0, y: 0 }));
}

$('add-form').addEventListener('input', updateTextPreview, { signal });

function clearSelection() {
  selection = null;
  origin = null;
  moveStart = null;
  updateTextPreview();
  setSampling(false);
  showSelection(null);
  updateButtons();
}

function receive(asset: ImageAsset | null) {
  revision++;
  history.reset();
  view.select();
  clearSelection();
  canvas.width = asset?.bitmap.width ?? 0;
  canvas.height = asset?.bitmap.height ?? 0;
  if (asset) context.drawImage(asset.bitmap, 0, 0);
  view.fit();
}

function point(event: PointerEvent): Point {
  const bounds = canvas.getBoundingClientRect();
  return {
    x: Math.round(
      Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)) *
        canvas.width,
    ),
    y: Math.round(
      Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)) *
        canvas.height,
    ),
  };
}

function areaBetween(a: Point, b: Point): Crop {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

function inside(area: Crop, point: Point) {
  return (
    point.x >= area.x &&
    point.y >= area.y &&
    point.x < area.x + area.width &&
    point.y < area.y + area.height
  );
}

function moveSelection(start: Crop, dx: number, dy: number) {
  selection = {
    ...start,
    x: Math.max(0, Math.min(canvas.width - start.width, start.x + dx)),
    y: Math.max(0, Math.min(canvas.height - start.height, start.y + dy)),
  };
  showSelection(selection);
}

const arrowOffsets = new Map([
  ['ArrowLeft', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['ArrowUp', [0, -1]],
  ['ArrowDown', [0, 1]],
]);

outline.addEventListener(
  'keydown',
  (event) => {
    const offset = arrowOffsets.get(event.key);
    if (!offset || !selection || preview.hidden || origin || view.panning)
      return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    moveSelection(selection, offset[0] * step, offset[1] * step);
  },
  { signal },
);

stage.addEventListener(
  'pointerdown',
  (event) => {
    if (event.button !== 0 || origin || view.panning) return;
    const start = point(event);
    if (sampling) {
      background.value = colorAt(context, start.x, start.y);
      setSampling(false);
      return;
    }
    if (
      mode === 'text' &&
      selection &&
      !preview.hidden &&
      inside(selection, start)
    ) {
      moveStart = selection;
      event.preventDefault();
      outline.focus({ preventScroll: true });
    } else clearSelection();
    origin = { ...start, pointerId: event.pointerId };
    stage.setPointerCapture(event.pointerId);
  },
  { signal },
);

stage.addEventListener(
  'pointermove',
  (event) => {
    if (origin?.pointerId !== event.pointerId) return;
    const current = point(event);
    if (moveStart)
      moveSelection(moveStart, current.x - origin.x, current.y - origin.y);
    else showSelection(areaBetween(origin, current));
  },
  { signal },
);

stage.addEventListener(
  'pointerup',
  (event) => {
    if (origin?.pointerId !== event.pointerId) return;
    const end = point(event);
    if (moveStart) {
      moveSelection(moveStart, end.x - origin.x, end.y - origin.y);
      moveStart = null;
      origin = null;
      return;
    }
    const area = areaBetween(origin, end);
    if (area.width < 2 || area.height < 2) {
      clearSelection();
      return;
    }
    origin = null;
    selection = area;
    replacement.value = '';
    size.value = String(Math.max(1, Math.round(area.height * 0.78)));
    background.value = estimateBackground(context, area);
    showSelection(area);
    updateTextPreview();
    updateButtons();
    toast.show(mode === 'clear' ? '已从选区边缘估算背景色。' : '');
  },
  { signal },
);

stage.addEventListener(
  'lostpointercapture',
  (event) => {
    if (origin?.pointerId !== event.pointerId) return;
    if (moveStart) {
      selection = moveStart;
      showSelection(selection);
      moveStart = null;
      origin = null;
      return;
    }
    clearSelection();
  },
  { signal },
);
sample.addEventListener(
  'click',
  () => {
    view.select();
    setSampling(!sampling);
  },
  { signal },
);
document.addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'Escape' && sampling) setSampling(false);
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest('input, select, textarea, [contenteditable]')
    )
      return;
    if (
      !(event.metaKey || event.ctrlKey) ||
      event.altKey ||
      event.defaultPrevented
    )
      return;
    const key = event.key.toLowerCase();
    if (key === 'z' || key === 'y') {
      const step = key === 'y' || event.shiftKey ? 1 : -1;
      if (changeHistory(step)) event.preventDefault();
    }
  },
  { signal },
);

function applyEdit(edit: Edit) {
  drawEdit(context, edit);
  history.apply(edit);
  revision++;
  updateButtons();
}

$('clear-form').addEventListener(
  'submit',
  (event) => {
    event.preventDefault();
    if (!selection || clearFields.disabled) return;
    applyEdit({ kind: 'clear', area: selection, background: background.value });
    setSampling(false);
    toast.show('已清除选区内容。可以用「添加文字」在同一选区放置新字。');
  },
  { signal },
);

$('add-form').addEventListener(
  'submit',
  (event) => {
    event.preventDefault();
    const text = replacement.value.trim();
    if (!selection || addFields.disabled || !size.validity.valid || !text)
      return;
    applyEdit(textEdit(selection));
    clearSelection();
    toast.show('已添加文字。');
  },
  { signal },
);

function changeHistory(step: -1 | 1) {
  const asset = input.get();
  if (!asset || !history.move(step)) return false;
  revision++;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(asset.bitmap, 0, 0);
  history.replay((edit) => drawEdit(context, edit));
  clearSelection();
  toast.show(step === -1 ? '已撤销。' : '已重做。');
  return true;
}

undo.addEventListener('click', () => changeHistory(-1), { signal });
redo.addEventListener('click', () => changeHistory(1), { signal });

function png() {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(Error('图片编码失败。'));
    }, 'image/png');
  });
}

async function exportImage(action: 'copy' | 'download') {
  const asset = input.get();
  if (!asset) return;
  const current = revision;
  try {
    if (action === 'copy') {
      copying = true;
      updateButtons();
      await copyImage(png());
    } else {
      const blob = await png();
      if (current !== revision) return;
      downloadImage(blob, outputName(asset.file.name, 'edited', 'image/png'));
    }
    if (current === revision)
      toast.show(action === 'copy' ? '已复制图片。' : '已下载 PNG。');
  } catch {
    if (current === revision)
      toast.show(
        action === 'copy'
          ? '复制失败，请允许剪贴板访问，或下载 PNG。'
          : '导出失败，请重试。',
      );
  } finally {
    if (action === 'copy') copying = false;
    if (!signal.aborted) updateButtons();
  }
}

copy.addEventListener('click', () => void exportImage('copy'), { signal });
download.addEventListener('click', () => void exportImage('download'), {
  signal,
});
$('load-example').addEventListener(
  'click',
  () => void input.load(exampleImage()),
  { signal },
);

function dispose() {
  revision++;
  events.abort();
  input.dispose();
  toast.dispose();
}
window.addEventListener(
  'pagehide',
  (event) => {
    if (!event.persisted) dispose();
  },
  { signal },
);
if (import.meta.hot) import.meta.hot.dispose(dispose);

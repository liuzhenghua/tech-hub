export function mountViewport(
  viewport: HTMLElement,
  stage: HTMLElement,
  canvas: HTMLCanvasElement,
  controls: {
    zoomIn: HTMLButtonElement;
    zoomOut: HTMLButtonElement;
    fit: HTMLButtonElement;
    level: HTMLOutputElement;
    select: HTMLButtonElement;
    pan: HTMLButtonElement;
  },
  signal: AbortSignal,
) {
  const maxZoom = 8;
  let scale: number | null = null;
  let panning = false;
  let drag: {
    id: number;
    x: number;
    y: number;
    left: number;
    top: number;
  } | null = null;

  function setMode(pan: boolean) {
    panning = pan;
    controls.pan.setAttribute('aria-pressed', String(pan));
    controls.select.setAttribute('aria-pressed', String(!pan));
    viewport.classList.toggle('pan-mode', pan);
  }

  controls.pan.addEventListener('click', () => setMode(true), { signal });
  controls.select.addEventListener('click', () => setMode(false), { signal });
  viewport.addEventListener(
    'pointerdown',
    (event) => {
      if (!panning || event.button !== 0 || drag) return;
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: viewport.scrollLeft,
        top: viewport.scrollTop,
      };
      viewport.setPointerCapture(event.pointerId);
      viewport.classList.add('panning');
    },
    { signal },
  );
  viewport.addEventListener(
    'pointermove',
    (event) => {
      if (drag?.id !== event.pointerId) return;
      viewport.scrollTo(
        drag.left + drag.x - event.clientX,
        drag.top + drag.y - event.clientY,
      );
    },
    { signal },
  );
  viewport.addEventListener(
    'lostpointercapture',
    (event) => {
      if (drag?.id !== event.pointerId) return;
      drag = null;
      viewport.classList.remove('panning');
    },
    { signal },
  );

  function fitScale() {
    return Math.min(
      1,
      viewport.clientWidth / canvas.width,
      viewport.clientHeight / canvas.height,
    );
  }

  function layout() {
    if (!canvas.width || !canvas.height || !viewport.clientWidth) return;
    const minimum = fitScale() / 4;
    if (scale !== null) scale = Math.max(minimum, scale);
    const current = scale ?? fitScale();
    stage.style.width = `${canvas.width * current}px`;
    stage.style.height = `${canvas.height * current}px`;
    controls.level.value = `${Math.max(1, Math.round(current * 100))}%`;
    controls.zoomOut.disabled = current <= minimum;
    controls.zoomIn.disabled = current >= maxZoom;
  }

  function zoom(factor: number, anchor?: { x: number; y: number }) {
    const minimum = fitScale() / 4;
    const current = scale ?? fitScale();
    const target = Math.min(maxZoom, Math.max(minimum, current * factor));
    if (target === current) return;
    const bounds = stage.getBoundingClientRect();
    const frame = viewport.getBoundingClientRect();
    const cursorX = anchor?.x ?? frame.left + viewport.clientWidth / 2;
    const cursorY = anchor?.y ?? frame.top + viewport.clientHeight / 2;
    const x = (cursorX - bounds.left) / current;
    const y = (cursorY - bounds.top) / current;
    scale = target;
    layout();
    const next = stage.getBoundingClientRect();
    viewport.scrollLeft += next.left + x * target - cursorX;
    viewport.scrollTop += next.top + y * target - cursorY;
  }

  viewport.addEventListener(
    'wheel',
    (event) => {
      const unit = event.deltaMode;
      const delta = event.deltaY;
      if (!delta || !event.cancelable) return;
      event.preventDefault();
      if (drag) return;
      const pixels =
        delta * (unit === 1 ? 16 : unit === 2 ? viewport.clientHeight : 1);
      const step = Math.max(-150, Math.min(150, pixels));
      zoom(Math.exp(-step * 0.003), { x: event.clientX, y: event.clientY });
    },
    { signal, passive: false },
  );

  function fit() {
    scale = null;
    layout();
    viewport.scrollTo(0, 0);
  }

  controls.zoomIn.addEventListener('click', () => zoom(1.5), { signal });
  controls.zoomOut.addEventListener('click', () => zoom(1 / 1.5), { signal });
  controls.fit.addEventListener('click', fit, { signal });
  const observer = new ResizeObserver(layout);
  observer.observe(viewport);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });

  return {
    fit,
    select: () => setMode(false),
    get panning() {
      return panning;
    },
  };
}

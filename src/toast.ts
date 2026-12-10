import './toast.css';

export function createToast(element?: HTMLElement) {
  const bubble = element ?? document.createElement('div');
  bubble.classList.add('toast');
  bubble.setAttribute('role', 'status');
  bubble.setAttribute('aria-atomic', 'true');
  if (typeof bubble.showPopover === 'function') bubble.popover = 'manual';
  bubble.hidden = true;
  if (!element) document.body.append(bubble);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  function clear() {
    clearTimeout(timer);
    bubble.hidePopover?.();
    bubble.hidden = true;
    bubble.textContent = '';
  }

  function show(text: string, duration = 3200) {
    if (disposed) return;
    clear();
    if (!text || !bubble.isConnected) return;
    bubble.hidden = false;
    bubble.showPopover?.();
    bubble.textContent = text;
    timer = setTimeout(clear, duration);
  }

  return {
    show,
    dispose() {
      clear();
      disposed = true;
      if (!element) bubble.remove();
    },
  };
}

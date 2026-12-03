import './toast.css';

export function createToast(element: HTMLElement) {
  element.classList.add('toast');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  function show(text: string, duration = 3200) {
    if (disposed) return;
    clearTimeout(timer);
    element.textContent = text;
    if (text) timer = setTimeout(() => show(''), duration);
  }

  return {
    show,
    dispose() {
      show('');
      disposed = true;
    },
  };
}

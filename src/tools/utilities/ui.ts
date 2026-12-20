import { icon } from '../shared/icons';
export function decorateCopyButtons(root: HTMLElement): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>(
    '[data-copy]',
  )) {
    const label = button.textContent!.trim();
    button.classList.add('editor-icon');
    button.setAttribute('aria-label', label);
    button.title = label;
    button.replaceChildren(icon('copy'));
  }
  updateCopyButtons(root);
}
export function updateCopyButtons(root: HTMLElement): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>(
    '[data-copy]',
  )) {
    button.disabled = !element<HTMLInputElement | HTMLTextAreaElement>(
      root,
      button.dataset.copy!,
    ).value;
  }
}
export function element<T extends HTMLElement = HTMLElement>(
  root: HTMLElement,
  id: string,
): T {
  return root.querySelector<T>('#' + id)!;
}
export function copyAction(
  message: (text: string) => void,
  disposed: () => boolean,
) {
  return async (button: HTMLButtonElement, value: string) => {
    let result: string;
    try {
      await navigator.clipboard.writeText(value);
      result = '已复制。';
    } catch {
      result = '复制失败，请手动选中内容复制。';
    }
    if (!disposed() && button.isConnected) message(result);
  };
}
export function reactiveInputs(
  root: HTMLElement,
  run: () => void,
  cancel: () => void,
) {
  const events = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function reset() {
    clearTimeout(timer);
    cancel();
  }
  function schedule() {
    reset();
    timer = setTimeout(run, 180);
  }
  root.addEventListener('input', schedule, { signal: events.signal });
  root.addEventListener('change', schedule, { signal: events.signal });
  return {
    reset,
    runNow() {
      reset();
      run();
    },
    dispose() {
      events.abort();
      reset();
    },
  };
}

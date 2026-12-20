import './catalog-views.css';
import template from './catalog-views.html?raw';

export function mountViewSwitcher(
  root: HTMLElement,
  grid: HTMLElement,
  key: string,
  signal: AbortSignal,
) {
  root.innerHTML = template;
  const buttons = root.querySelectorAll('button');
  function show(view: string) {
    grid.dataset.view = view;
    for (const button of buttons)
      button.setAttribute('aria-pressed', String(button.value === view));
  }
  let initial = 'grid';
  try {
    if (localStorage.getItem(key) === 'list') initial = 'list';
  } catch {
    // The view still works when browser storage is disabled.
  }
  show(initial);
  for (const button of buttons) {
    button.addEventListener(
      'click',
      () => {
        show(button.value);
        try {
          localStorage.setItem(key, button.value);
        } catch {
          // Keep the selection for the current page.
        }
      },
      { signal },
    );
  }
}

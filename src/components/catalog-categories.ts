import './catalog-categories.css';
import template from './catalog-categories.html?raw';

export function mountCategoryMenu(
  options: HTMLElement,
  signal: AbortSignal,
  onSelect?: () => void,
) {
  const container = options.parentElement!;
  options.insertAdjacentHTML('beforebegin', template);
  const toggle =
    container.querySelector<HTMLButtonElement>('#category-toggle')!;
  toggle.setAttribute('aria-controls', options.id);
  const expanded = () => toggle.getAttribute('aria-expanded') === 'true';
  function close() {
    toggle.setAttribute('aria-expanded', 'false');
  }
  function dismiss(event: Event) {
    if (expanded() && !container.contains(event.target as Node)) close();
  }
  toggle.addEventListener(
    'click',
    () => {
      toggle.setAttribute('aria-expanded', String(!expanded()));
    },
    { signal },
  );
  options.addEventListener(
    'click',
    (event) => {
      if (!(event.target as Element).closest('button')) return;
      if (expanded()) {
        close();
        toggle.focus({ preventScroll: true });
      }
      onSelect?.();
    },
    { signal },
  );
  container.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && expanded()) {
        close();
        toggle.focus();
      }
    },
    { signal },
  );
  document.addEventListener('pointerdown', dismiss, { signal });
  document.addEventListener('focusin', dismiss, { signal });
  signal.addEventListener('abort', () => toggle.remove(), { once: true });
  return {
    categoryName: toggle.querySelector<HTMLElement>('#category-name')!,
    categoryCount: toggle.querySelector<HTMLElement>('#category-count')!,
    focusCategory() {
      // Returning to an empty search input would open recent searches over the filters.
      const target = toggle.getClientRects().length
        ? toggle
        : options.querySelector<HTMLButtonElement>(
            'button[aria-pressed="true"]',
          );
      target?.focus();
    },
  };
}

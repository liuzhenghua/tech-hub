import { trackActiveSection } from './active-section';

/** Keep the active entry visible without scrolling the article or its parents. */
function revealEntry(nav: HTMLElement, entry: HTMLElement) {
  const top = entry.offsetTop;
  const bottom = top + entry.offsetHeight;
  if (top < nav.scrollTop) nav.scrollTop = top;
  else if (bottom > nav.scrollTop + nav.clientHeight)
    nav.scrollTop = bottom - nav.clientHeight;
}

function jumpToHeading(heading: HTMLElement) {
  let parent = heading.closest('details');
  while (parent) {
    parent.open = true;
    parent = parent.parentElement?.closest('details') ?? null;
  }
  heading.scrollIntoView({ block: 'start' });
}

export function mountReaderOutline(
  outline: HTMLDetailsElement,
  body: HTMLElement,
) {
  const headings = [...body.querySelectorAll<HTMLElement>('h2,h3')].filter(
    (heading) => heading.textContent.trim(),
  );
  if (!headings.length) return;

  const summary = outline.querySelector('summary')!;
  const current = summary.querySelector<HTMLElement>('.outline-current')!;
  const nav = outline.querySelector('nav')!;
  const wide = window.matchMedia('(min-width: 1000px)');
  const events = new AbortController();
  const { signal } = events;
  let active: HTMLButtonElement | undefined;

  function showActive() {
    if (outline.open && active) revealEntry(nav, active);
    else if (outline.open) nav.scrollTop = 0;
  }

  function close() {
    summary.focus({ preventScroll: true });
    outline.open = false;
  }

  function resetLayout() {
    outline.open = wide.matches;
  }

  function dismissOutside(event: Event) {
    if (
      !wide.matches &&
      outline.open &&
      !outline.contains(event.target as Node)
    )
      outline.open = false;
  }

  const buttons = headings.map((heading) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = heading.textContent;
    button.className = 'outline-entry';
    if (heading.tagName === 'H3') button.classList.add('outline-child');
    button.onclick = () => {
      if (!wide.matches) close();
      jumpToHeading(heading);
    };
    return button;
  });
  nav.replaceChildren(...buttons);
  outline.hidden = false;
  resetLayout();
  const stopTracking = trackActiveSection(body, headings, (index) => {
    active?.removeAttribute('aria-current');
    active = buttons[index];
    current.textContent = active?.textContent || '';
    active?.setAttribute('aria-current', 'location');
    showActive();
  });

  wide.addEventListener('change', resetLayout, { signal });
  document.addEventListener('pointerdown', dismissOutside, { signal });
  document.addEventListener('focusin', dismissOutside, { signal });
  outline.addEventListener('toggle', showActive, { signal });
  outline.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && outline.open) close();
    },
    { signal },
  );

  return () => {
    events.abort();
    stopTracking();
    nav.replaceChildren();
    current.textContent = '';
    outline.open = false;
    outline.hidden = true;
  };
}

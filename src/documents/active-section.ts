interface Section {
  index: number;
  top: number;
}

function sectionAt(sections: Section[], scrollY: number) {
  let low = 0;
  let high = sections.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (sections[mid].top <= scrollY + 1) low = mid + 1;
    else high = mid;
  }
  return sections[low - 1]?.index ?? -1;
}

/** Report the outline index at the same offset used by heading links. */
export function trackActiveSection(
  body: HTMLElement,
  headings: readonly HTMLElement[],
  onChange: (index: number) => void,
): () => void {
  const doc = body.ownerDocument;
  const view = doc.defaultView!;
  const root = doc.documentElement;
  const events = new AbortController();
  const { signal } = events;
  let sections: Section[] | undefined;
  let current: number | undefined;
  let frame: number | undefined;

  function measure() {
    return headings.flatMap((heading, index) => {
      // Closed details can hide headings without removing them from the outline.
      const rect = heading.getClientRects()[0];
      if (!rect) return [];
      const margin = parseFloat(view.getComputedStyle(heading).scrollMarginTop);
      return [{ index, top: rect.top + view.scrollY - margin }];
    });
  }

  function update() {
    frame = undefined;
    sections ??= measure();
    // Short final sections may never reach the heading offset.
    const end = root.scrollHeight - root.clientHeight;
    const index =
      end > 0 && view.scrollY > 0 && view.scrollY >= end - 1
        ? (sections.at(-1)?.index ?? -1)
        : sectionAt(sections, view.scrollY);
    if (index === current) return;
    current = index;
    onChange(index);
  }

  function schedule() {
    if (frame === undefined && !signal.aborted)
      frame = view.requestAnimationFrame(update);
  }

  function invalidate() {
    sections = undefined;
    schedule();
  }

  const observer = new view.ResizeObserver(invalidate);
  observer.observe(body);
  view.addEventListener('scroll', schedule, { signal, passive: true });
  view.addEventListener('resize', invalidate, { signal });
  doc.addEventListener('toggle', invalidate, { signal, capture: true });
  schedule();
  return () => {
    events.abort();
    observer.disconnect();
    if (frame !== undefined) view.cancelAnimationFrame(frame);
  };
}

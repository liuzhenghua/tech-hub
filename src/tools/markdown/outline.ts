export function populateOutline(
  outline: HTMLElement,
  content: HTMLElement,
  createEntry: (heading: HTMLElement) => HTMLButtonElement | HTMLAnchorElement,
) {
  const headings = [
    ...content.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'),
  ].filter((heading) => heading.textContent.trim());
  outline.replaceChildren();
  outline.hidden = !headings.length;
  if (!headings.length) return;

  const baseLevel = Math.min(
    ...headings.map((heading) => Number(heading.tagName[1])),
  );
  const label = document.createElement('strong');
  label.textContent = '本页目录';
  outline.append(label);
  for (const heading of headings) {
    const entry = createEntry(heading);
    entry.className = 'outline-entry';
    entry.textContent = heading.textContent.trim();
    entry.style.setProperty(
      '--outline-indent',
      `${(Number(heading.tagName[1]) - baseLevel) * 10}px`,
    );
    outline.append(entry);
  }
}

export function mountPreviewOutline(root: HTMLElement) {
  const content = root.querySelector<HTMLElement>('#markdown-preview')!;
  const outline = root.querySelector<HTMLElement>('.preview-outline')!;
  const observer = new MutationObserver(() => {
    populateOutline(outline, content, (heading) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.onclick = () => heading.scrollIntoView({ block: 'start' });
      return button;
    });
  });
  observer.observe(content, { childList: true });
  return () => observer.disconnect();
}

import { exitPreviewExpansion } from './panel-expansion';

const scrollSurfaces = 'textarea, .json-tree, .markdown-body';

export function createPanelSwitcher(host: HTMLElement) {
  const restoreByPanel = new WeakMap<Element, () => void>();

  return (panel: HTMLElement): (() => void) | undefined => {
    const previous = host.firstElementChild;
    if (previous === panel) return;
    if (previous) {
      exitPreviewExpansion(previous);
      const positions = Array.from(
        previous.querySelectorAll<HTMLElement>(scrollSurfaces),
        (element) => ({
          element,
          top: element.scrollTop,
          left: element.scrollLeft,
        }),
      );
      restoreByPanel.set(previous, () => {
        for (const { element, top, left } of positions) {
          element.scrollTop = top;
          element.scrollLeft = left;
        }
      });
    }

    host.replaceChildren(panel);
    return restoreByPanel.get(panel);
  };
}

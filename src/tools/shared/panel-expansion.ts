import { setButtonLabel } from './button-label';

const exitEvent = 'exit-preview-expansion';

/** Exit before detaching a cached panel or moving focus outside the editor. */
export function exitPreviewExpansion(root: Element): void {
  root
    .querySelector('.editor.preview-expanded')
    ?.dispatchEvent(new Event(exitEvent));
}

export function isolatePanel(panel: HTMLElement) {
  const background: HTMLElement[] = [];
  const scope = panel.closest('main') ?? panel.ownerDocument.body;
  const { HTMLElement } = panel.ownerDocument.defaultView!;
  for (let node = panel; node !== scope;) {
    const parent = node.parentElement;
    if (!parent) break;
    for (const sibling of parent.children) {
      if (sibling !== node && sibling instanceof HTMLElement && !sibling.inert)
        background.push(sibling);
    }
    node = parent;
  }
  for (const node of background) node.inert = true;
  return () => {
    for (const node of background) node.inert = false;
  };
}

/** Expand the existing preview so diagrams and scroll state remain intact. */
export function mountPreviewExpansion(
  root: HTMLElement,
  selector = '#preview-expand',
  label = '全屏预览',
): () => void {
  const button = root.querySelector<HTMLButtonElement>(selector)!;
  const panel = button.closest<HTMLElement>('.editor')!;
  const view = panel.ownerDocument.defaultView!;
  let restore: (() => void) | undefined;
  function update(expanded: boolean) {
    panel.classList.toggle('preview-expanded', expanded);
    setButtonLabel(button, expanded ? '退出全屏' : label);
    button.setAttribute('aria-pressed', String(expanded));
  }
  function exit() {
    if (!restore) return;
    view.removeEventListener('keydown', onKeydown);
    restore();
    restore = undefined;
    update(false);
  }
  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      exit();
      button.focus();
    }
  }
  function toggle() {
    if (restore) exit();
    else {
      restore = isolatePanel(panel);
      view.addEventListener('keydown', onKeydown);
      update(true);
    }
    button.focus();
  }
  button.addEventListener('click', toggle);
  panel.addEventListener(exitEvent, exit);
  return () => {
    exit();
    button.removeEventListener('click', toggle);
    panel.removeEventListener(exitEvent, exit);
  };
}

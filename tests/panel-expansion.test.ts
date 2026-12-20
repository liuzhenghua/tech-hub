import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  exitPreviewExpansion,
  mountPreviewExpansion,
} from '../src/tools/shared/panel-expansion';
import { createPanelSwitcher } from '../src/tools/shared/panel-switcher';

class Surface extends EventTarget {
  inert = false;
  children: Surface[] = [];
  constructor(readonly parentElement?: Surface) {
    super();
    parentElement?.children.push(this);
  }
}

function fixture() {
  const view = Object.assign(new EventTarget(), { HTMLElement: Surface });
  const main = new Surface();
  const header = new Surface(main);
  const host = new Surface(main);
  const tool = new Surface(host);
  const draft = new Surface(tool);
  const toolbar = new Surface(draft);
  const editors = new Surface(draft);
  const input = new Surface(editors);
  let expanded = false;
  const output = Object.assign(new Surface(editors), {
    ownerDocument: { defaultView: view },
    closest: () => main,
    classList: {
      toggle: (_name: string, active: boolean) => (expanded = active),
    },
  });
  let focusCount = 0;
  const attributes = new Map<string, string>();
  const button = Object.assign(new EventTarget(), {
    closest: () => output,
    querySelector: () => null,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    focus: () => focusCount++,
  });
  const root = Object.assign(draft, {
    querySelector: (selector: string) =>
      selector === '.editor.preview-expanded'
        ? expanded
          ? output
          : null
        : button,
  }) as unknown as HTMLElement;
  const previous = Object.assign(tool, {
    querySelector: root.querySelector,
    querySelectorAll: () => [],
  });
  const workspace = Object.assign(host, {
    firstElementChild: previous,
    replaceChildren: () => assert.equal(expanded, false),
  }) as unknown as HTMLElement;
  return {
    root,
    header,
    input,
    toolbar,
    switchTool: () => createPanelSwitcher(workspace)({} as HTMLElement),
    toggle: () => button.dispatchEvent(new Event('click')),
    escape: () =>
      view.dispatchEvent(
        Object.assign(new Event('keydown'), { key: 'Escape' }),
      ),
    focused: () => focusCount,
    pressed: () => attributes.get('aria-pressed'),
    label: () => attributes.get('aria-label'),
  };
}

test('a nested editor isolates the page header and restores only its own background on Escape', (t) => {
  const f = fixture();
  t.after(mountPreviewExpansion(f.root));
  f.toolbar.inert = true;
  f.toggle();
  assert.equal(f.header.inert, true);
  assert.equal(f.input.inert, true);
  assert.equal(f.pressed(), 'true');
  assert.equal(f.label(), '退出全屏');
  f.escape();
  assert.equal(f.focused(), 2);
  assert.equal(f.header.inert, false);
  assert.equal(f.input.inert, false);
  assert.equal(f.toolbar.inert, true);
  assert.equal(f.pressed(), 'false');
  assert.equal(f.label(), '全屏预览');
});

test('reuse, switching cached tools and disposal close fullscreen without reclaiming focus', () => {
  const f = fixture();
  const dispose = mountPreviewExpansion(f.root, '#output-fullscreen', '全屏');
  for (const exit of [
    () => exitPreviewExpansion(f.root),
    f.switchTool,
    dispose,
  ]) {
    f.toggle();
    const focused = f.focused();
    assert.equal(f.header.inert, true);
    exit();
    f.escape();
    assert.equal(f.focused(), focused);
    assert.equal(f.header.inert, false);
    assert.equal(f.input.inert, false);
    assert.equal(f.pressed(), 'false');
    assert.equal(f.label(), '全屏');
  }
  f.toggle();
  assert.equal(f.header.inert, false);
});

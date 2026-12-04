import markup from './panel.html?raw';
import { createCopyFeedback } from '../../copy-feedback';
import {
  activeCategory,
  addCategory,
  addEntry,
  type ClipboardEntry,
} from './model';
import { openClipboardStorage } from './storage';
import { mountClipboardSync } from './sync-dialog';
import { icon } from '../shared/icons';
import { mountClipboardDetails } from './details';

export function mountClipboard(root: HTMLElement): () => void {
  root.innerHTML = markup;
  const storage = openClipboardStorage();
  let state = storage.state;
  const events = new AbortController();
  const copyFeedback = createCopyFeedback();
  const details = mountClipboardDetails(root);
  root.querySelector('#clipboard-category-form button')!.prepend(icon('plus'));
  root.querySelector('#clipboard-entry-form button')!.prepend(icon('plus'));
  root.querySelector('#clipboard-sync-open')!.prepend(icon('refresh'));
  const drafts = new Map<string, string>();
  let disposed = false;
  const node = <T extends HTMLElement>(id: string) =>
    root.querySelector<T>('#clipboard-' + id)!;
  const message = (text: string, failed = false) => {
    node('status').textContent = text;
    node('status').classList.toggle('error', failed);
  };
  function persist() {
    try {
      storage.save(state);
      message('已保存到当前浏览器');
    } catch (error) {
      message((error as Error).message, true);
    }
  }
  function button(label: string, action: () => void) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', action);
    return element;
  }
  function iconButton(
    name: Parameters<typeof icon>[0],
    label: string,
    action: (element: HTMLButtonElement) => void,
  ) {
    const element = button('', () => action(element));
    element.className = 'clipboard-icon-button';
    element.title = label;
    element.setAttribute('aria-label', label);
    element.append(icon(name));
    return element;
  }
  async function copy(entry: ClipboardEntry, button: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(entry.text);
      if (!disposed && root.contains(button)) copyFeedback.show(button);
    } catch {
      if (!disposed) message('复制失败，请选中文本手动复制。', true);
    }
  }
  function entryRow(entry: ClipboardEntry) {
    const row = document.createElement('div');
    row.className = 'clipboard-entry';
    const text = document.createElement('span');
    text.className = 'clipboard-entry-preview';
    text.textContent = entry.text || '空条目';
    const edit = iconButton('edit', '编辑条目', () =>
      details.show(entry.text, (value) => {
        if (!activeCategory(state).entries.includes(entry))
          throw Error('条目已更新，请取消后重新打开编辑。');
        const previous = entry.text;
        entry.text = value;
        try {
          storage.save(state);
        } catch (error) {
          entry.text = previous;
          throw error;
        }
        text.textContent = value;
        message('条目已保存');
      }),
    );
    const remove = iconButton('trash', '删除条目', () => {
      const category = activeCategory(state);
      category.entries = category.entries.filter(
        (item) => item.id !== entry.id,
      );
      persist();
      render();
    });
    remove.classList.add('clipboard-delete');
    const copyButton = iconButton(
      'copy',
      '复制条目',
      (element) => void copy(entry, element),
    );
    row.append(text, edit, remove, copyButton);
    return row;
  }
  function render() {
    copyFeedback.resetAll();
    const category = activeCategory(state);
    node<HTMLTextAreaElement>('entry-text').value =
      drafts.get(category.id) || '';
    node('title').textContent = category.name;
    node('count').textContent = `${category.entries.length} 条`;
    node('empty').hidden = category.entries.length > 0;
    node('entries').replaceChildren(...category.entries.map(entryRow));
    const categories = state.categories.map((item) => {
      const tab = button(`${item.name} · ${item.entries.length}`, () => {
        state.activeId = item.id;
        persist();
        render();
      });
      tab.setAttribute('aria-pressed', String(item.id === state.activeId));
      return tab;
    });
    node('categories').replaceChildren(...categories);
  }
  function submitCategory(event: Event) {
    event.preventDefault();
    const name = node<HTMLInputElement>('category-name');
    try {
      addCategory(state, name.value, crypto.randomUUID());
      name.value = '';
      persist();
      render();
    } catch (error) {
      message((error as Error).message, true);
    }
  }
  function submitEntry(event: Event) {
    event.preventDefault();
    const text = node<HTMLTextAreaElement>('entry-text');
    try {
      addEntry(state, text.value, crypto.randomUUID());
      text.value = '';
      drafts.delete(state.activeId);
      persist();
      render();
      text.focus();
    } catch (error) {
      message((error as Error).message, true);
    }
  }
  node<HTMLTextAreaElement>('entry-text').addEventListener(
    'input',
    () => {
      drafts.set(state.activeId, node<HTMLTextAreaElement>('entry-text').value);
    },
    { signal: events.signal },
  );
  node('category-form').addEventListener('submit', submitCategory, {
    signal: events.signal,
  });
  node('entry-form').addEventListener('submit', submitEntry, {
    signal: events.signal,
  });
  const disposeSync = mountClipboardSync(
    root,
    storage,
    () => state,
    (next) => {
      state = next;
      render();
      message('已与仓库同步');
    },
    message,
  );
  render();
  if (storage.error) message(storage.error, true);
  return () => {
    disposed = true;
    copyFeedback.dispose();
    details.dispose();
    disposeSync();
    events.abort();
    root.replaceChildren();
  };
}

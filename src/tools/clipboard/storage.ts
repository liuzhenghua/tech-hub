import { createClipboard, parseClipboard, type ClipboardState } from './model';
const key = 'tool-clipboard-content';

export interface ClipboardSyncBase {
  target: string;
  state: ClipboardState;
}

export function openClipboardStorage() {
  let raw: string | null = null;
  let state: ClipboardState;
  let base: ClipboardSyncBase | undefined;
  let error: string | undefined;
  try {
    raw = localStorage.getItem(key);
    const data = raw === null ? null : JSON.parse(raw);
    state = raw === null ? createClipboard() : parseClipboard(data);
    if (typeof data?.sync?.target === 'string')
      base = {
        target: data.sync.target,
        state: parseClipboard(data.sync.state),
      };
  } catch {
    state = createClipboard();
    error = '读取本地剪贴板失败，原有存储未修改。请先检查浏览器存储。';
  }

  function verify() {
    if (error) throw Error(error);
    if (localStorage.getItem(key) !== raw)
      throw Error('其他标签页已修改剪贴板，请保留当前修改后刷新页面。');
  }

  return {
    state,
    error,
    verify,
    baseFor(target: string) {
      return base?.target === target ? base.state : null;
    },
    save(next: ClipboardState, synced = base) {
      verify();
      const updated = JSON.stringify({ ...next, sync: synced });
      try {
        localStorage.setItem(key, updated);
      } catch {
        throw Error('本地保存失败，请复制重要内容；当前页面内的内容仍保留。');
      }
      raw = updated;
      if (synced !== base) base = structuredClone(synced);
    },
  };
}

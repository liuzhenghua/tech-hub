import { config } from '../../config';
import {
  rememberedRepositoryPassphrase,
  unlockTokenBox,
} from '../../documents/token';
import type { ClipboardState } from './model';
import type { openClipboardStorage } from './storage';
import {
  clipboardFiles,
  mergeClipboards,
  readClipboardFiles,
} from './sync-data';
import { openClipboardRepository } from './sync-repository';

function action(label: string, value: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.value = value;
  button.textContent = label;
  return button;
}

function summary(state: ClipboardState) {
  const count = state.categories.reduce(
    (sum, category) => sum + category.entries.length,
    0,
  );
  return `${state.categories.length} 个类目，${count} 条内容`;
}

export function mountClipboardSync(
  root: HTMLElement,
  storage: ReturnType<typeof openClipboardStorage>,
  getLocal: () => ClipboardState,
  applied: (state: ClipboardState) => void,
) {
  const dialog = root.querySelector<HTMLDialogElement>(
    '#clipboard-sync-dialog',
  )!;
  const open = root.querySelector<HTMLButtonElement>('#clipboard-sync-open')!;
  const form = dialog.querySelector('form')!;
  const passphrase = dialog.querySelector('input')!;
  const unlock = dialog.querySelector<HTMLElement>('.clipboard-sync-unlock')!;
  let requirePassphrase = false;
  const choices = dialog.querySelector<HTMLElement>('#clipboard-sync-choices')!;
  const notice = dialog.querySelector<HTMLElement>('#clipboard-sync-notice')!;
  const close = dialog.querySelector<HTMLButtonElement>(
    '#clipboard-sync-close',
  )!;
  const events = new AbortController();
  let operation: AbortController | undefined;
  dialog.querySelector('#clipboard-sync-target')!.textContent =
    `${config.owner}/${config.repo} · tool_data/clipboard/`;

  function showStatus(text: string) {
    choices.replaceChildren();
    notice.textContent = text;
  }

  function ask(
    signal: AbortSignal,
    question: string,
    options: { side: 'local' | 'remote'; label: string; detail?: string }[],
  ): Promise<'local' | 'remote'> {
    signal.throwIfAborted();
    showStatus(question);
    return new Promise((resolve, reject) => {
      const listeners = new AbortController();
      signal.addEventListener(
        'abort',
        () => {
          listeners.abort();
          reject(signal.reason);
        },
        { signal: listeners.signal },
      );
      for (const { side, label, detail } of options) {
        const option = document.createElement('div');
        if (detail !== undefined) {
          const text = document.createElement('pre');
          text.textContent = detail;
          option.append(text);
        }
        const button = action(label, side);
        button.addEventListener(
          'click',
          () => {
            listeners.abort();
            showStatus('正在同步…');
            resolve(side);
          },
          { signal: listeners.signal },
        );
        option.append(button);
        choices.append(option);
      }
      choices.querySelector('button')?.focus();
    });
  }

  async function resolveToken() {
    try {
      return await unlockTokenBox(
        config.tokenBox,
        passphrase.value || rememberedRepositoryPassphrase() || '',
      );
    } catch (error) {
      requirePassphrase = true;
      throw error;
    }
  }

  async function synchronize(signal: AbortSignal) {
    storage.verify();
    const local = getLocal();
    const token = await resolveToken();
    signal.throwIfAborted();
    const repository = await openClipboardRepository(config, token, signal);
    const base = storage.baseFor(repository.target);
    for (let attempt = 0; attempt < 3; attempt++) {
      const snapshot = await repository.read();
      const remote = readClipboardFiles(snapshot.files);
      if (!base && attempt === 0) {
        await ask(
          signal,
          `首次同步。本机有 ${summary(local)}，${snapshot.files.size ? '仓库有 ' + summary(remote) : '仓库尚无剪贴板数据'}。`,
          [{ side: 'local', label: '确认同步' }],
        );
      }
      const merged = await mergeClipboards(base, local, remote, (conflict) =>
        ask(signal, `${conflict.kind}存在冲突，请选择保留的版本。`, [
          {
            side: 'local',
            label: '用本机版本',
            detail: conflict.local
              ? `${conflict.local.label}\n${conflict.local.text}`
              : '已删除',
          },
          {
            side: 'remote',
            label: '用仓库版本',
            detail: conflict.remote
              ? `${conflict.remote.label}\n${conflict.remote.text}`
              : '已删除',
          },
        ]),
      );
      signal.throwIfAborted();
      storage.verify();
      if (await repository.write(snapshot, clipboardFiles(merged))) {
        signal.throwIfAborted();
        storage.save(merged, { target: repository.target, state: merged });
        applied(merged);
        showStatus('同步完成。');
        return;
      }
      showStatus('仓库已更新，正在重新合并…');
    }
    throw Error('仓库持续更新，请稍后再同步。');
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (operation || (passphrase.required && !passphrase.value)) return;
    operation = new AbortController();
    const { signal } = operation;
    form.hidden = true;
    showStatus('正在同步…');
    try {
      await synchronize(signal);
    } catch (error) {
      if (!signal.aborted)
        showStatus(
          error instanceof Error ? error.message : '同步失败，请重试。',
        );
    } finally {
      operation = undefined;
      passphrase.value = '';
      updateUnlock();
      form.hidden = !config.tokenBox;
    }
  }

  function updateUnlock() {
    unlock.hidden = !requirePassphrase && !!rememberedRepositoryPassphrase();
    passphrase.required = !unlock.hidden;
  }

  open.addEventListener(
    'click',
    () => {
      if (operation) return;
      requirePassphrase = false;
      updateUnlock();
      form.hidden = !config.tokenBox;
      showStatus(config.tokenBox ? '' : '尚未配置文档库访问凭证。');
      dialog.showModal();
      if (!form.hidden) {
        if (passphrase.required) passphrase.focus();
        else form.querySelector('button')?.focus();
      }
    },
    { signal: events.signal },
  );
  function cancel() {
    passphrase.value = '';
    if (!operation) return;
    operation.abort();
    showStatus('同步已取消。');
  }

  close.addEventListener(
    'click',
    () => {
      cancel();
      dialog.close();
    },
    { signal: events.signal },
  );
  dialog.addEventListener('cancel', cancel, { signal: events.signal });
  form.addEventListener('submit', submit, { signal: events.signal });
  return () => {
    operation?.abort();
    passphrase.value = '';
    dialog.close();
    events.abort();
  };
}

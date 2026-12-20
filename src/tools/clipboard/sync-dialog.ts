import { config } from '../../config';
import {
  rememberedRepositoryPassphrase,
  watchStoredAccess,
} from '../../documents/storage';
import { unlockTokenBox } from '../../documents/token';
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

export function mountClipboardSync(
  root: HTMLElement,
  storage: ReturnType<typeof openClipboardStorage>,
  getLocal: () => ClipboardState,
  applied: (state: ClipboardState) => void,
  message: (text: string, failed?: boolean) => void,
) {
  const dialog = root.querySelector<HTMLDialogElement>(
    '#clipboard-sync-dialog',
  )!;
  const open = root.querySelector<HTMLButtonElement>('#clipboard-sync-open')!;
  const syncLabel = open.querySelector('span')!;
  const form = dialog.querySelector('form')!;
  const passphrase = dialog.querySelector('input')!;
  const choices = dialog.querySelector<HTMLElement>('#clipboard-sync-choices')!;
  const notice = dialog.querySelector<HTMLElement>('#clipboard-sync-notice')!;
  const close = dialog.querySelector<HTMLButtonElement>(
    '#clipboard-sync-close',
  )!;
  const events = new AbortController();
  let operation:
    { controller: AbortController; remembered: boolean } | undefined;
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
    if (!dialog.open) dialog.showModal();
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
            dialog.close();
            showStatus('');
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

  async function synchronize(token: string, signal: AbortSignal) {
    storage.verify();
    const local = structuredClone(getLocal());
    const revision = JSON.stringify(local);
    function verifyLocal() {
      storage.verify();
      if (JSON.stringify(getLocal()) !== revision)
        throw Error('同步期间本机剪贴板已更新，请再次点击同步。');
    }
    signal.throwIfAborted();
    const repository = await openClipboardRepository(config, token, signal);
    const base = storage.baseFor(repository.target);
    for (let attempt = 0; attempt < 3; attempt++) {
      const snapshot = await repository.read();
      const remote = readClipboardFiles(snapshot.files);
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
      verifyLocal();
      if (await repository.write(snapshot, clipboardFiles(merged))) {
        signal.throwIfAborted();
        verifyLocal();
        storage.save(merged, { target: repository.target, state: merged });
        applied(merged);
        return;
      }
      syncLabel.textContent = '正在重新合并…';
    }
    throw Error('仓库持续更新，请稍后再同步。');
  }

  function promptForPassphrase() {
    form.hidden = false;
    showStatus('');
    if (!dialog.open) dialog.showModal();
    passphrase.focus();
  }

  async function start(secret: string, remembered: boolean) {
    if (operation) return;
    operation = { controller: new AbortController(), remembered };
    const { signal } = operation.controller;
    open.setAttribute('aria-disabled', 'true');
    syncLabel.textContent = '正在同步…';
    form.hidden = true;
    dialog.close();
    message('');
    try {
      const token = await unlockTokenBox(config.tokenBox, secret).catch(
        (error: Error) => {
          if (!signal.aborted) {
            promptForPassphrase();
            message(error.message, true);
          }
          return null;
        },
      );
      if (token && !signal.aborted) await synchronize(token, signal);
    } catch (error) {
      if (!signal.aborted)
        message(
          error instanceof Error ? error.message : '同步失败，请重试。',
          true,
        );
    } finally {
      operation = undefined;
      open.removeAttribute('aria-disabled');
      syncLabel.textContent = '同步';
    }
  }

  open.addEventListener(
    'click',
    () => {
      if (operation || dialog.open) return;
      if (!config.tokenBox) {
        message('尚未配置文档库访问凭证。', true);
        return;
      }
      const secret = rememberedRepositoryPassphrase();
      if (secret) void start(secret, true);
      else promptForPassphrase();
    },
    { signal: events.signal },
  );

  function cancel() {
    passphrase.value = '';
    dialog.close();
    if (!operation) return;
    operation.controller.abort();
    message('同步已取消。');
  }

  watchStoredAccess(() => {
    if (operation?.remembered && !rememberedRepositoryPassphrase()) cancel();
  }, events.signal);
  close.addEventListener('click', cancel, { signal: events.signal });
  dialog.addEventListener('cancel', cancel, { signal: events.signal });
  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      const secret = passphrase.value;
      passphrase.value = '';
      if (secret) void start(secret, false);
    },
    { signal: events.signal },
  );
  return () => {
    operation?.controller.abort();
    passphrase.value = '';
    dialog.close();
    events.abort();
  };
}

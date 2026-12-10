import { createToast } from '../../toast';
export function mountClipboardDetails(root: HTMLElement) {
  const dialog = root.querySelector<HTMLDialogElement>('#clipboard-detail')!;
  const form = dialog.querySelector('form')!;
  const text = form.querySelector('textarea')!;
  const toast = createToast(
    form.querySelector<HTMLElement>('#clipboard-detail-error')!,
  );
  const cancel = form.querySelector('#clipboard-detail-cancel')!;
  const events = new AbortController();
  let save: ((value: string) => void) | undefined;
  let initialText = '';

  cancel.addEventListener('click', () => dialog.close(), {
    signal: events.signal,
  });
  dialog.addEventListener(
    'close',
    () => {
      if (dialog.open) return;
      save = undefined;
      initialText = '';
      text.value = '';
      toast.show('');
    },
    { signal: events.signal },
  );
  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      try {
        if (text.value !== initialText) {
          if (!text.value.trim()) throw Error('请输入条目内容');
          save?.(text.value);
        }
        dialog.close();
      } catch (failure) {
        toast.show((failure as Error).message, 4500);
      }
    },
    { signal: events.signal },
  );
  return {
    show(value: string, onSave: (value: string) => void) {
      save = onSave;
      text.value = value;
      initialText = text.value;
      dialog.showModal();
    },
    dispose() {
      toast.dispose();
      dialog.close();
      events.abort();
    },
  };
}

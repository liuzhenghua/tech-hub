import { createToast } from '../../toast';
import markup from './time-panel.html?raw';
import { timestampDate, formatDate, parseDate } from './time';
import {
  element,
  copyAction,
  decorateCopyButtons,
  updateCopyButtons,
} from './ui';
import { mountOptionTabs } from '../shared/option-tabs';
export function mountTime(root: HTMLElement): () => void {
  root.innerHTML = markup;
  decorateCopyButtons(root);
  const toast = createToast();
  const copy = copyAction(toast.show, () => events.signal.aborted);
  const events = new AbortController();
  const disposeTabs = ['time-zone', 'time-unit'].map((id) =>
    mountOptionTabs(element<HTMLSelectElement>(root, id)),
  );
  const input = (id: string) =>
    element<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      root,
      id,
    );
  const utc = () => input('time-zone').value === 'utc';
  element(root, 'zone-name').textContent =
    `本地：${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
  function convert(direction: 'date' | 'stamp', report = true) {
    toast.show('');
    try {
      if (direction === 'date') {
        const date = timestampDate(
          input('timestamp').value,
          input('time-unit').value,
        );
        input('date-output').value =
          `${formatDate(date, utc())} ${utc() ? 'UTC' : '（本地时间）'}\nISO：${date.toISOString()}`;
      } else {
        const date = parseDate(input('date-input').value, utc());
        input('stamp-output').value =
          `秒：${Math.floor(date.getTime() / 1000)}\n毫秒：${date.getTime()}`;
      }
      if (report) toast.show('转换完成');
    } catch (error) {
      input(direction === 'date' ? 'date-output' : 'stamp-output').value = '';
      toast.show(error instanceof Error ? error.message : String(error));
    } finally {
      updateCopyButtons(root);
    }
  }
  function now(report = true) {
    const date = new Date();
    input('timestamp').value = String(
      input('time-unit').value === 'seconds'
        ? Math.floor(date.getTime() / 1000)
        : date.getTime(),
    );
    input('date-input').value = formatDate(date, utc());
    convert('date', false);
    convert('stamp', report);
  }
  element(root, 'time-now').addEventListener('click', () => now(), {
    signal: events.signal,
  });
  element(root, 'time-convert').addEventListener(
    'click',
    () => convert('date'),
    { signal: events.signal },
  );
  element(root, 'date-convert').addEventListener(
    'click',
    () => convert('stamp'),
    { signal: events.signal },
  );
  function clearResults(event: Event) {
    const field = (event.target as HTMLElement).id;
    if (field === 'timestamp' || field === 'time-unit' || field === 'time-zone')
      input('date-output').value = '';
    if (field === 'date-input' || field === 'time-zone')
      input('stamp-output').value = '';
    toast.show('');
    updateCopyButtons(root);
  }
  root.addEventListener('input', clearResults, { signal: events.signal });
  root.addEventListener('change', clearResults, { signal: events.signal });
  for (const [button, target] of [
    ['copy-date', 'date-output'],
    ['copy-stamp', 'stamp-output'],
  ]) {
    const node = element<HTMLButtonElement>(root, button);
    node.addEventListener('click', () => void copy(node, input(target).value), {
      signal: events.signal,
    });
  }
  now(false);
  return () => {
    events.abort();
    toast.dispose();
    disposeTabs.forEach((dispose) => dispose());
  };
}

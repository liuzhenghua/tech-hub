import { createToast } from '../../toast';
import markup from './regex-panel.html?raw';
import type { RegexMatch } from './regex';
import { highlightMatches, matchCard } from './regex-render';
import { createAnalysisTask } from './task';
import {
  element,
  reactiveInputs,
  copyAction,
  decorateCopyButtons,
  updateCopyButtons,
} from './ui';
import { mountRegexSyntax } from './regex-syntax';
import { readRegexDraft, writeRegexDraft } from './regex-storage';
const idleHint = '输入表达式和测试文本，或填入日期示例。';
export function mountRegex(root: HTMLElement): () => void {
  root.innerHTML = markup;
  decorateCopyButtons(root);
  const disposeSyntax = mountRegexSyntax(root);
  const status = element(root, 'utility-status');
  const toast = createToast();
  const copy = copyAction(toast.show, () => events.signal.aborted);
  const pattern = element<HTMLInputElement>(root, 'regex-pattern');
  const text = element<HTMLTextAreaElement>(root, 'regex-text');
  const matches = element(root, 'regex-matches');
  const highlighted = element(root, 'regex-highlight');
  const events = new AbortController();
  const flags = [
    ...root.querySelectorAll<HTMLInputElement>('[name="regex-flag"]'),
  ];
  function saveDraft() {
    if (
      !writeRegexDraft({
        pattern: pattern.value,
        text: text.value,
        flags: flags
          .filter((flag) => flag.checked)
          .map((flag) => flag.value)
          .join(''),
      })
    )
      toast.show('本地保存失败，请复制重要内容。');
  }
  const copyButton = element<HTMLButtonElement>(root, 'copy-regex-text');
  copyButton.addEventListener(
    'click',
    () => void copy(copyButton, text.value),
    {
      signal: events.signal,
    },
  );
  function showError(message: string) {
    status.textContent = message;
    status.classList.add('error');
    matches.dataset.emptyMessage = '匹配失败，请检查表达式和测试文本。';
    matches.removeAttribute('aria-busy');
  }
  const task = createAnalysisTask<{
    matches: RegexMatch[];
    truncated: boolean;
  }>((result) => {
    if (!root.isConnected) return;
    status.textContent = result.truncated
      ? '匹配超过 1,000 个，仅显示前 1,000 个。'
      : `${result.matches.length} 个匹配`;
    matches.dataset.emptyMessage = '没有匹配项。';
    highlightMatches(highlighted, text.value, result.matches);
    matches.replaceChildren(...result.matches.map(matchCard));
    matches.removeAttribute('aria-busy');
  }, showError);
  function clearResult() {
    updateCopyButtons(root);
    task.cancel();
    matches.replaceChildren();
    matches.dataset.emptyMessage = '输入表达式和文本以查看匹配详情';
    matches.removeAttribute('aria-busy');
    highlighted.textContent = text.value;
    status.classList.remove('error');
    status.textContent = pattern.value ? '等待测试…' : idleHint;
  }
  function run() {
    if (!pattern.value) {
      status.textContent = text.value ? '请输入正则表达式。' : idleHint;
      return;
    }
    if (text.value.length > 1_000_000 || pattern.value.length > 10_000) {
      showError('测试文本最多 100 万字符，表达式最多 1 万字符。');
      return;
    }
    const flags = [
      ...root.querySelectorAll<HTMLInputElement>('[name="regex-flag"]:checked'),
    ]
      .map((input) => input.value)
      .join('');
    status.textContent = '正在匹配…';
    matches.dataset.emptyMessage = '正在匹配…';
    matches.setAttribute('aria-busy', 'true');
    task.run({
      kind: 'regex',
      pattern: pattern.value,
      flags,
      text: text.value,
    });
  }
  const analysis = reactiveInputs(root, run, clearResult);
  function example() {
    pattern.value = String.raw`(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})`;
    text.value =
      '今天是 2024-03-15，会议安排在 2024-04-01。\n项目截止日期：2024-12-25。';
    analysis.runNow();
    saveDraft();
  }
  element(root, 'regex-example').addEventListener('click', example, {
    signal: events.signal,
  });
  element(root, 'regex-clear').addEventListener(
    'click',
    () => {
      pattern.value = '';
      text.value = '';
      analysis.reset();
      toast.show('已清空');
      saveDraft();
    },
    { signal: events.signal },
  );
  const draft = readRegexDraft();
  if (draft) {
    pattern.value = draft.pattern;
    text.value = draft.text;
    flags.forEach((flag) => {
      flag.checked = draft.flags.includes(flag.value);
    });
  }
  analysis.runNow();
  root.addEventListener('input', saveDraft, { signal: events.signal });
  root.addEventListener('change', saveDraft, { signal: events.signal });
  return () => {
    disposeSyntax();
    analysis.dispose();
    events.abort();
    toast.dispose();
  };
}

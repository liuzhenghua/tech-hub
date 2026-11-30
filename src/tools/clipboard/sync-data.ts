import {
  createClipboard,
  parseClipboard,
  type ClipboardEntry,
  type ClipboardState,
} from './model';

const categoriesFile = 'categories.json';
const entriesDirectory = 'entries/';

interface EntryRecord {
  categoryId: string;
  text: string;
}

export type ClipboardFiles = Map<string, string>;

function format(value: unknown) {
  return JSON.stringify(value, null, 2) + '\n';
}

export function clipboardFiles(state: ClipboardState): ClipboardFiles {
  const files = new Map([
    [
      categoriesFile,
      format(
        state.categories
          .map(({ id, name }) => ({ id, name }))
          .sort((a, b) => (a.id < b.id ? -1 : Number(a.id > b.id))),
      ),
    ],
  ]);
  for (const category of state.categories)
    for (const { id, text } of category.entries)
      files.set(
        entriesDirectory + encodeURIComponent(id) + '.json',
        format({
          categoryId: category.id,
          text,
        }),
      );
  return files;
}

export function readClipboardFiles(files: ClipboardFiles): ClipboardState {
  if (!files.size) return createClipboard();
  const index: unknown = JSON.parse(files.get(categoriesFile) ?? 'null');
  if (!Array.isArray(index)) throw Error('仓库剪贴板缺少有效的类目索引。');
  const categories = parseClipboard({
    categories: index.map((category) => ({ ...category, entries: [] })),
  }).categories;
  const byId = new Map(categories.map((category) => [category.id, category]));
  for (const [path, content] of files) {
    if (path === categoriesFile) continue;
    const match = /^entries\/([^/]+)\.json$/.exec(path);
    const id = match && decodeURIComponent(match[1]);
    const entry = JSON.parse(content) as EntryRecord | null;
    const category = entry && byId.get(entry.categoryId);
    if (!id || !category || typeof entry.text !== 'string')
      throw Error('仓库剪贴板文件格式有误。');
    category.entries.push({ id, text: entry.text });
  }
  const state = parseClipboard({ categories });
  if (clipboardFiles(state).size !== files.size)
    throw Error('仓库剪贴板的条目 ID 重复。');
  return state;
}

interface SyncRecord {
  label: string;
  categoryId: string;
  text: string;
}

function records(state: ClipboardState) {
  const result = new Map<string, SyncRecord>();
  for (const { id, name, entries } of state.categories) {
    result.set('category:' + id, { label: '类目', categoryId: id, text: name });
    for (const entry of entries)
      result.set('entry:' + entry.id, {
        label: name,
        categoryId: id,
        text: entry.text,
      });
  }
  return result;
}

function same(a?: SyncRecord, b?: SyncRecord) {
  return a?.categoryId === b?.categoryId && a?.text === b?.text;
}

export interface ClipboardConflict {
  kind: '类目' | '条目';
  local?: SyncRecord;
  remote?: SyncRecord;
}

function assemble(
  merged: Map<string, SyncRecord>,
  local: ClipboardState,
  remote: ClipboardState,
  firstSync: boolean,
) {
  const categories = new Map<string, ClipboardState['categories'][number]>();
  const idsByName = new Map<string, string>();
  for (const { id } of [...remote.categories, ...local.categories]) {
    const category = merged.get('category:' + id);
    if (!category) continue;
    const canonicalId = idsByName.get(category.text) ?? id;
    idsByName.set(category.text, canonicalId);
    const target = categories.get(canonicalId) ?? {
      id: canonicalId,
      name: category.text,
      entries: [],
    };
    categories.set(id, target);
  }
  const remoteIds = new Set(
    remote.categories.flatMap(({ entries }) => entries.map(({ id }) => id)),
  );
  const texts = new Map<string, Map<string, ClipboardEntry>>();
  for (const [key, record] of merged) {
    if (!key.startsWith('entry:')) continue;
    const category = categories.get(record.categoryId);
    if (!category) throw Error('合并后的条目缺少所属类目，请检查仓库文件。');
    const id = key.slice('entry:'.length);
    const seen = texts.get(category.id) ?? new Map();
    const existing = firstSync ? seen.get(record.text) : undefined;
    if (existing) {
      if (!remoteIds.has(existing.id) && remoteIds.has(id)) existing.id = id;
      continue;
    }
    const entry = { id, text: record.text };
    seen.set(record.text, entry);
    texts.set(category.id, seen);
    category.entries.push(entry);
  }
  const ordered = [
    ...local.categories.map(({ id }) => categories.get(id)),
    ...categories.values(),
  ].filter((category) => category !== undefined);
  return parseClipboard({
    activeId: categories.get(local.activeId)?.id,
    categories: [...new Set(ordered)],
  });
}

export async function mergeClipboards(
  base: ClipboardState | null,
  local: ClipboardState,
  remote: ClipboardState,
  choose: (conflict: ClipboardConflict) => Promise<'local' | 'remote'>,
) {
  const previous = base ? records(base) : null;
  const left = records(local);
  const right = records(remote);
  const merged = new Map<string, SyncRecord>();
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const l = left.get(key);
    const r = right.get(key);
    const old = previous?.get(key);
    let value: SyncRecord | undefined;
    if (same(l, r) || (previous ? same(r, old) : !r)) value = l;
    else if (previous ? same(l, old) : !l) value = r;
    else
      value =
        (await choose({
          kind: key.startsWith('category:') ? '类目' : '条目',
          local: l,
          remote: r,
        })) === 'local'
          ? l
          : r;
    if (value) merged.set(key, value);
  }
  return assemble(merged, local, remote, !base);
}

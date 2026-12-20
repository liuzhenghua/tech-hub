const historyLimit = 5;
const queryLimit = 80;
export interface SearchHistoryOptions {
  storage: {
    store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
    key: string;
  } | null;
  match?: 'terms' | 'phrase';
}

export function normalizeSearch(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase();
}

export function createSearchHistory({
  storage,
  match = 'terms',
}: SearchHistoryOptions) {
  let entries: string[] = [];
  // Phrase searches must replay literal whitespace and character width.
  const queryKey =
    match === 'phrase'
      ? (value: string) => value.toLowerCase()
      : normalizeSearch;

  function cleanQuery(value: unknown): string {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    const query = match === 'phrase' ? trimmed : trimmed.replace(/\s+/g, ' ');
    return query.length <= queryLimit ? query : '';
  }

  function readHistory(raw: string | null): string[] {
    try {
      const data: unknown = JSON.parse(raw ?? '[]');
      if (!Array.isArray(data)) return [];
      const recent = new Map<string, string>();
      for (const value of data) {
        const query = cleanQuery(value);
        if (!query) continue;
        const key = queryKey(query);
        if (!recent.has(key)) recent.set(key, query);
        if (recent.size === historyLimit) break;
      }
      return [...recent.values()];
    } catch {
      return [];
    }
  }

  // Other tabs may have added or removed searches since the last interaction.
  function list(): readonly string[] {
    if (storage) {
      try {
        entries = readHistory(storage.store.getItem(storage.key));
      } catch {
        storage = null;
      }
    }
    return entries.slice();
  }

  function save(next: string[]) {
    entries = next;
    if (!storage) return;
    try {
      if (entries.length)
        storage.store.setItem(storage.key, JSON.stringify(entries));
      else storage.store.removeItem(storage.key);
    } catch {
      storage = null;
    }
  }

  function without(query: string) {
    const key = queryKey(query);
    return list().filter((entry) => queryKey(entry) !== key);
  }

  return {
    list,
    add(value: string) {
      const query = cleanQuery(value);
      if (query) save([query, ...without(query)].slice(0, historyLimit));
    },
    remove(value: string) {
      const query = cleanQuery(value);
      if (query) save(without(query));
    },
    clear() {
      save([]);
    },
  };
}

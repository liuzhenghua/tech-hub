import type { BrowserStorage } from './types';

export const PASSPHRASE_KEY = 'tech-hub:passphrase:v1';
export const DOCUMENT_CACHE_KEY = 'tech-hub:documents:v1';

export function repositoryStorage(): BrowserStorage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

export function rememberedRepositoryPassphrase(
  storage: Pick<Storage, 'getItem'> | null = repositoryStorage(),
) {
  try {
    return storage?.getItem(PASSPHRASE_KEY) || null;
  } catch {
    return null;
  }
}

export function watchStoredAccess(onChange: () => void, signal: AbortSignal) {
  window.addEventListener('pageshow', onChange, { signal });
  window.addEventListener(
    'storage',
    (event) => {
      if (event.key !== PASSPHRASE_KEY && event.key !== null) return;
      if (event.storageArea === repositoryStorage()) onChange();
    },
    { signal },
  );
}

// The tools catalog can lock without loading the document reader or parsing its cache.
export function clearStoredAccess(storage: BrowserStorage | null) {
  let cleared = true;
  for (const key of [PASSPHRASE_KEY, DOCUMENT_CACHE_KEY]) {
    try {
      storage?.removeItem(key);
    } catch {
      cleared = false;
    }
  }
  return cleared;
}

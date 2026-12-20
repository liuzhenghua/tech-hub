import type {
  BrowserStorage,
  CacheData,
  DocumentEntry,
  FolderAliases,
  Preview,
} from './types';
import { isDocumentPath } from '../document-paths';
import { DOCUMENT_CACHE_KEY } from './storage';
import { parseFolderAliases } from './folders';
export class DocumentCache {
  data: CacheData;
  constructor(
    private storage: BrowserStorage,
    private scope: string,
    directory = 'docs',
  ) {
    this.data = {
      scope,
      entries: [],
      documents: {},
      previews: {},
      updatedAt: 0,
    };
    try {
      const saved = JSON.parse(
        storage.getItem(DOCUMENT_CACHE_KEY) || 'null',
      ) as CacheData | null;
      if (
        saved?.scope === scope &&
        Array.isArray(saved.entries) &&
        saved.documents &&
        typeof saved.documents === 'object'
      ) {
        this.data = saved;
        this.data.folders = parseFolderAliases(
          saved.folders?.sha,
          saved.folders?.names,
        );
        this.data.previews ||= {};
        for (const [path, preview] of Object.entries(this.data.previews))
          if (typeof preview.standalone !== 'boolean')
            delete this.data.previews[path];
        this.data.entries = saved.entries.filter((x) =>
          isDocumentPath(x.path, directory),
        );
        for (const path of Object.keys(this.data.documents))
          if (!isDocumentPath(path, directory))
            delete this.data.documents[path];
      }
    } catch {
      /* Unavailable or corrupted browser storage is optional. */
    }
  }
  save() {
    try {
      this.storage.setItem(DOCUMENT_CACHE_KEY, JSON.stringify(this.data));
    } catch {
      /* Browsing still works if storage is full. */
    }
  }
  index(entries: DocumentEntry[], folders?: FolderAliases) {
    this.data.entries = entries;
    this.data.folders = folders;
    this.data.updatedAt = Date.now();
    const shas = new Map(entries.map((x) => [x.path, x.sha]));
    for (const [path, item] of Object.entries(this.data.documents))
      if (shas.get(path) !== item.sha) delete this.data.documents[path];
    for (const [path, item] of Object.entries(this.data.previews))
      if (shas.get(path) !== item.sha) delete this.data.previews[path];
    this.save();
  }
  preview(path: string) {
    return this.data.previews[path];
  }
  putPreview(path: string, sha: string | undefined, preview: Preview) {
    this.data.previews[path] = { ...preview, sha };
    this.save();
  }
  get(path: string) {
    return this.data.documents[path];
  }
  put(path: string, sha: string | undefined, markdown: string, title: string) {
    if (markdown.length > 150000) return;
    delete this.data.documents[path];
    this.data.documents[path] = { sha, markdown, title };
    const paths = Object.keys(this.data.documents);
    while (paths.length > 10) delete this.data.documents[paths.shift()!];
    this.save();
  }
  reset() {
    this.data = {
      scope: this.scope,
      entries: [],
      documents: {},
      previews: {},
      updatedAt: 0,
    };
  }
  clear() {
    this.reset();
    try {
      this.storage.removeItem(DOCUMENT_CACHE_KEY);
    } catch {
      /* Storage may be disabled. */
    }
  }
}

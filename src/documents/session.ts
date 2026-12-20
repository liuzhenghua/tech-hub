import { Repository } from './repository';
import {
  PASSPHRASE_KEY,
  rememberedRepositoryPassphrase,
  clearStoredAccess,
} from './storage';
import { unlockTokenBox } from './token';
import { DocumentCache } from './cache';
import { documentGroups } from './groups';
import { buildDocumentIndex } from './indexer';
import { extractPreview } from './preview';
import { loadFolderAliases } from './folders';
import type {
  BrowserStorage,
  DocumentEntry,
  FolderAliases,
  Preview,
  DocumentSource,
  RepositoryConfig,
} from './types';
export { PASSPHRASE_KEY } from './storage';
export class DocumentSession {
  entries: DocumentEntry[] = [];
  folders?: FolderAliases;
  source: DocumentSource | null = null;
  readonly previews = new Map<string, Preview>();
  private generation = 0;
  private remember = false;
  private readTimes = new Map<string, number>();
  private reads = new Map<string, Promise<string>>();
  private indexTask: { generation: number; promise: Promise<string[]> } | null =
    null;
  readonly cache: DocumentCache | null;
  constructor(
    readonly config: RepositoryConfig & { tokenBox: string },
    private storage: BrowserStorage | null,
    private connect: (token: string) => DocumentSource = (token) =>
      new Repository(config, token),
    private decrypt = unlockTokenBox,
  ) {
    this.cache = storage
      ? new DocumentCache(
          storage,
          `${config.owner}/${config.repo}:${config.docsDir ?? 'docs'}:${config.tokenBox}`,
          config.docsDir ?? 'docs',
        )
      : null;
  }
  restore(): string | null {
    const secret = rememberedRepositoryPassphrase(this.storage);
    if (!secret) return null;
    this.remember = true;
    this.entries = this.cache?.data.entries || [];
    this.folders = this.cache?.data.folders;
    for (const { path } of this.entries) {
      const time = this.cache?.data.readTimes?.[path];
      if (typeof time === 'number' && Number.isFinite(time) && time > 0)
        this.readTimes.set(path, time);
    }
    for (const [path, preview] of Object.entries(
      this.cache?.data.previews || {},
    ))
      this.previews.set(path, preview);
    return secret;
  }
  async unlock(secret: string, remember: boolean): Promise<boolean> {
    const generation = ++this.generation;
    const token = await this.decrypt(this.config.tokenBox, secret);
    if (generation !== this.generation) return false;
    const candidate = this.connect(token);
    try {
      const entries = await candidate.list(this.entries);
      if (generation !== this.generation) {
        candidate.close();
        return false;
      }
      this.source?.close();
      this.source = candidate;
      this.reads.clear();
      this.entries = entries;
      if (this.folders?.sha !== candidate.foldersFile?.sha)
        this.folders = undefined;
      this.remember = remember;
      const shas = new Map(entries.map((entry) => [entry.path, entry.sha]));
      for (const [path, preview] of this.previews)
        if (shas.get(path) !== preview.sha) this.previews.delete(path);
      for (const path of this.readTimes.keys())
        if (!shas.has(path)) this.readTimes.delete(path);
      if (remember) {
        if (this.cache)
          this.cache.data.readTimes = Object.fromEntries(this.readTimes);
        this.cache?.index(entries, this.folders);
      } else this.cache?.clear();
      try {
        if (remember) this.storage?.setItem(PASSPHRASE_KEY, secret);
        else this.storage?.removeItem(PASSPHRASE_KEY);
      } catch {}
      return true;
    } catch (error) {
      candidate.close();
      throw error;
    }
  }
  async read(path: string): Promise<string> {
    const cached = this.remember ? this.cache?.get(path) : undefined;
    if (cached) return cached.markdown;
    if (!this.source) throw Error('正在连接仓库，未缓存的文档需要联网读取。');
    const pending = this.reads.get(path);
    if (pending) return pending;
    const task = this.source.file(path).finally(() => {
      if (this.reads.get(path) === task) this.reads.delete(path);
    });
    this.reads.set(path, task);
    return task;
  }
  preview(path: string): Preview | undefined {
    return (
      this.previews.get(path) ||
      (this.remember ? this.cache?.preview(path) : undefined)
    );
  }
  record(path: string, markdown: string, preview: Preview) {
    const sha = this.entries.find((entry) => entry.path === path)?.sha;
    this.previews.set(path, { ...preview, sha });
    if (this.remember) {
      this.cache?.putPreview(path, sha, preview);
      this.cache?.put(path, sha, markdown, preview.title || path);
    }
  }
  lastReadAt(path: string) {
    return this.readTimes.get(path) ?? 0;
  }
  recordReading(path: string) {
    if (!this.entries.some((entry) => entry.path === path)) return;
    this.readTimes.set(path, Date.now());
    if (this.remember && this.cache) {
      this.cache.data.readTimes = Object.fromEntries(this.readTimes);
      this.cache.save();
    }
  }
  buildIndex(): Promise<string[]> {
    if (this.indexTask?.generation === this.generation)
      return this.indexTask.promise;
    const generation = this.generation;
    const source = this.source;
    const active = () =>
      generation === this.generation && source === this.source;
    const index = buildDocumentIndex(
      this.entries,
      (path) => this.preview(path),
      (path) => this.read(path),
      (path, markdown) => this.record(path, markdown, extractPreview(markdown)),
      active,
    );
    const times = source?.modificationTimes?.(this.entries);
    const folders = loadFolderAliases(source, this.folders);
    const promise = Promise.all([index, times, folders])
      .then(([missing, , aliases]) => {
        if (active() && source) {
          this.folders = aliases;
          if (this.remember) this.cache?.index(this.entries, aliases);
        }
        return missing;
      })
      .finally(() => {
        if (this.indexTask?.promise === promise) this.indexTask = null;
      });
    this.indexTask = { generation, promise };
    return promise;
  }
  groups() {
    return documentGroups(this.entries, (path) => this.preview(path));
  }
  groupFor(path: string) {
    return this.groups().find(
      (group) =>
        group.entry.path === path ||
        group.children.some((child) => child.path === path),
    );
  }
  reset() {
    this.generation++;
    this.source?.close();
    this.source = null;
    this.reads.clear();
    this.indexTask = null;
    this.entries = [];
    this.folders = undefined;
    this.previews.clear();
    this.readTimes.clear();
    this.remember = false;
    this.cache?.reset();
  }
  lock() {
    this.reset();
    return clearStoredAccess(this.storage);
  }
  get remembersPassphrase() {
    return this.remember;
  }
  cancelPending() {
    this.generation++;
  }
  dispose() {
    this.reset();
  }
}

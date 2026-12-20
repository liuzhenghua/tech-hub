export interface RepositoryConfig {
  owner: string;
  repo: string;
  docsDir?: string;
}
export interface DocumentEntry {
  path: string;
  sha: string;
  type?: string;
  modifiedAt?: number;
  modifiedRef?: string;
}
export interface Preview {
  searchText?: string;
  standalone?: boolean;
  title?: string;
  text: string;
  sha?: string;
}
export interface CachedDocument {
  sha?: string;
  markdown: string;
  title: string;
}
export interface FolderAliases {
  sha: string;
  names: Readonly<Record<string, string>>;
}
export interface CacheData {
  scope: string;
  entries: DocumentEntry[];
  documents: Record<string, CachedDocument>;
  previews: Record<string, Preview>;
  folders?: FolderAliases;
  readTimes?: Record<string, number>;
  updatedAt: number;
}
export interface RepositoryImage {
  path: string;
  encoding: string;
  content: string;
}
export interface DocumentSource {
  readonly foldersFile?: DocumentEntry;
  list(cached?: readonly DocumentEntry[]): Promise<DocumentEntry[]>;
  file(path: string): Promise<string>;
  file(path: string, raw: true): Promise<string>;
  file(path: string, raw: false): Promise<RepositoryImage>;
  modificationTimes?(entries: DocumentEntry[]): Promise<void>;
  close(): void;
}
export type BrowserStorage = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem'
>;

import type { DocumentSource, FolderAliases } from './types';

function validPath(path: string) {
  return path.split('/').every((part) => part && part !== '.' && part !== '..');
}

export function parseFolderAliases(
  sha: unknown,
  data: unknown,
): FolderAliases | undefined {
  if (
    typeof sha !== 'string' ||
    !sha ||
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data)
  )
    return;
  const names = Object.entries(data).flatMap(([path, name]) => {
    if (!validPath(path) || typeof name !== 'string' || !name.trim()) return [];
    return [[path, name.trim()]];
  });
  return { sha, names: Object.fromEntries(names) };
}

export async function loadFolderAliases(
  source: DocumentSource | null,
  cached?: FolderAliases,
) {
  const file = source?.foldersFile;
  if (!source || !file) return;
  if (cached?.sha === file.sha) return cached;
  try {
    return parseFolderAliases(
      file.sha,
      JSON.parse(await source.file(file.path)),
    );
  } catch {
    // Folder names are optional. A missing or malformed descriptor must not hide documents.
    return undefined;
  }
}

export function folderLabel(relativePath: string, folders?: FolderAliases) {
  if (folders && Object.hasOwn(folders.names, relativePath))
    return folders.names[relativePath];
  return relativePath.slice(relativePath.lastIndexOf('/') + 1);
}

export function documentFolders(
  path: string,
  directory: string,
  folders?: FolderAliases,
) {
  const parts = path.slice(directory ? directory.length + 1 : 0).split('/');
  parts.pop();
  return parts.map((_, index) =>
    folderLabel(parts.slice(0, index + 1).join('/'), folders),
  );
}

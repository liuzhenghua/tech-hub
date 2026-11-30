import { decoder, fromBase64 } from '../shared/bytes';
import type { ClipboardFiles } from './sync-data';

const directory = 'tool_data/clipboard';

interface GitTreeEntry {
  path: string;
  type: 'tree' | 'blob' | 'commit';
  mode: string;
  sha: string;
}

interface GitSnapshot {
  head: string;
  tree: string;
  files: ClipboardFiles;
}

class GitHubError extends Error {
  constructor(readonly status: number) {
    super(
      `GitHub 请求失败（${status}）。请检查 Token、仓库权限和默认分支设置。`,
    );
  }
}

export async function openClipboardRepository(
  { owner, repo }: { owner: string; repo: string },
  token: string,
  signal: AbortSignal,
  fetcher = fetch,
) {
  const endpoint = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  async function request<T>(
    path: string,
    method = 'GET',
    body?: unknown,
  ): Promise<T> {
    const response = await fetcher(endpoint + path, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      signal,
    });
    if (!response.ok) throw new GitHubError(response.status);
    return response.json() as Promise<T>;
  }

  const repository = await request<{
    id: number;
    private: boolean;
    default_branch: string;
  }>('');
  if (!repository.private || !repository.default_branch)
    throw Error('剪贴板同步需要已初始化的私有仓库。');
  const branch = repository.default_branch
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  const readRef = '/git/ref/heads/' + branch;
  async function head() {
    return (await request<{ object: { sha: string } }>(readRef)).object.sha;
  }

  async function listTree(sha: string) {
    const tree = await request<{ tree: GitTreeEntry[]; truncated: boolean }>(
      '/git/trees/' + sha,
    );
    if (tree.truncated) throw Error('GitHub 返回的目录不完整，已停止同步。');
    return tree.tree;
  }

  async function subdirectory(entries: GitTreeEntry[], name: string) {
    const entry = entries.find(({ path }) => path === name);
    if (!entry) return [];
    if (entry.type !== 'tree') throw Error('剪贴板仓库目录格式有误。');
    return listTree(entry.sha);
  }

  async function read(): Promise<GitSnapshot> {
    const revision = await head();
    const commit = await request<{ tree: { sha: string } }>(
      '/git/commits/' + revision,
    );
    const tree = commit.tree.sha;
    const tools = await subdirectory(await listTree(tree), 'tool_data');
    const clipboard = await subdirectory(tools, 'clipboard');
    const entries = await subdirectory(clipboard, 'entries');
    const files = new Map<string, string>();
    const blobs = [
      ...clipboard.filter(({ path }) => path === 'categories.json'),
      ...entries
        .filter(({ path }) => path.endsWith('.json'))
        .map((entry) => ({
          ...entry,
          path: 'entries/' + entry.path,
        })),
    ];
    for (let i = 0; i < blobs.length; i += 6) {
      const batch = await Promise.all(
        blobs.slice(i, i + 6).map(async ({ path, sha, type, mode }) => {
          if (type !== 'blob' || mode !== '100644')
            throw Error('剪贴板数据必须是普通 JSON 文件。');
          const blob = await request<{ encoding: string; content: string }>(
            '/git/blobs/' + sha,
          );
          if (blob.encoding !== 'base64') throw Error('仓库文件编码有误。');
          return [path, decoder.decode(fromBase64(blob.content))] as const;
        }),
      );
      for (const [path, content] of batch) files.set(path, content);
    }
    return { head: revision, tree, files };
  }

  async function write(snapshot: GitSnapshot, files: ClipboardFiles) {
    const paths = new Set([...snapshot.files.keys(), ...files.keys()]);
    const changes = [...paths].filter(
      (path) => snapshot.files.get(path) !== files.get(path),
    );
    if (!changes.length) return true;
    if ((await head()) !== snapshot.head) return false;
    const tree = await request<{ sha: string }>('/git/trees', 'POST', {
      base_tree: snapshot.tree,
      tree: changes.map((path) => ({
        path: directory + '/' + path,
        mode: '100644',
        type: 'blob',
        ...(files.has(path) ? { content: files.get(path) } : { sha: null }),
      })),
    });
    const commit = await request<{ sha: string }>('/git/commits', 'POST', {
      message: 'Sync clipboard',
      tree: tree.sha,
      parents: [snapshot.head],
    });
    try {
      await request('/git/refs/heads/' + branch, 'PATCH', {
        sha: commit.sha,
        force: false,
      });
      return true;
    } catch (error) {
      if (error instanceof GitHubError && [409, 422].includes(error.status))
        if ((await head()) !== snapshot.head) return false;
      throw error;
    }
  }

  return {
    read,
    write,
    target: `${repository.id}:${owner}/${repo}@${repository.default_branch}`,
  };
}

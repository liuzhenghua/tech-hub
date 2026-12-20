import { documentHash } from '../routes';
import type { DocumentSession } from './session';
import type { DocumentEntry } from './types';

const icons = {
  folder:
    'M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM3 10h18',
  library: 'M4 4h4v16H4zM8 4h4v16H8zM14 5l4-1 4 15-4 1z',
  date: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16',
  arrow: 'M5 19 19 5M6 5h13v13',
  expand: 'm6 15 6-6 6 6',
};

export function catalogIcon(name: keyof typeof icons) {
  const icon = document.createElement('span');
  icon.className = 'catalog-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = `<svg viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`;
  return icon;
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function modificationDate(timestamp: number) {
  const time = document.createElement('time');
  const date = new Date(timestamp);
  time.dateTime = date.toISOString();
  time.title = '最后修改于 ' + date.toLocaleString('zh-CN');
  const label = document.createElement('span');
  label.textContent = dateFormat.format(date);
  time.append(catalogIcon('date'), label);
  return time;
}

function locationLabel(path: string, directory: string) {
  const parts = path.slice(directory ? directory.length + 1 : 0).split('/');
  parts.pop();
  const location = document.createElement('div');
  location.className = 'document-folder';
  location.title = path;
  const category = document.createElement('span');
  category.textContent = parts.shift() || '根目录';
  location.append(catalogIcon('folder'), category);
  if (parts.length) {
    const subfolder = document.createElement('span');
    subfolder.textContent = '/ ' + parts.join(' / ');
    location.append(subfolder);
  }
  return location;
}

function documentLink(
  path: string,
  title: string,
  open: (path: string) => void,
) {
  const link = document.createElement('a');
  link.href = documentHash(path);
  link.textContent = title;
  link.title = path;
  link.onclick = (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    open(path);
  };
  return link;
}

function childLinks(
  entries: DocumentEntry[],
  searching: boolean,
  session: DocumentSession,
  open: (path: string) => void,
) {
  const children = document.createElement('div');
  children.className = 'document-children';
  const count = document.createElement('button');
  count.type = 'button';
  const label = document.createElement('span');
  label.textContent = `${searching ? '命中 ' : ''}${entries.length} 篇子文档`;
  count.append(label, catalogIcon('expand'));
  const list = document.createElement('nav');
  list.className = 'document-children-list';
  list.id = 'children-' + crypto.randomUUID();
  list.setAttribute(
    'aria-label',
    searching ? '命中的子文档列表' : '子文档列表',
  );
  for (const { path } of entries) {
    const title =
      session.preview(path)?.title ||
      path.split('/').pop()!.replace(/\.md$/i, '');
    list.append(documentLink(path, title, open));
  }
  count.setAttribute('aria-controls', list.id);
  // Touch browsers do not consistently focus buttons when tapped.
  count.onclick = () => count.focus({ preventScroll: true });
  children.append(count, list);
  return children;
}

export function documentCard(
  entry: DocumentEntry,
  children: DocumentEntry[],
  searching: boolean,
  session: DocumentSession,
  open: (path: string) => void,
) {
  const { path, modifiedAt } = entry;
  const preview = session.preview(path);
  const card = document.createElement('div');
  card.className = 'document-card';
  card.dataset.path = path;
  const parts = path.split('/');
  const name = parts.pop()!.replace(/\.md$/i, '');
  const title =
    preview?.title ||
    (name.toLowerCase() === 'readme'
      ? (parts.at(-1) || session.config.repo) + ' · 概览'
      : name);
  const heading = document.createElement('h3');
  heading.append(documentLink(path, title, open));
  const excerpt = document.createElement('p');
  excerpt.className = 'document-excerpt';
  excerpt.textContent = preview?.text || '打开查看完整文档';
  card.append(
    locationLabel(path, session.config.docsDir || ''),
    catalogIcon('arrow'),
    heading,
    excerpt,
  );
  if (
    modifiedAt !== undefined &&
    Number.isFinite(new Date(modifiedAt).getTime())
  )
    card.append(modificationDate(modifiedAt));
  if (children.length)
    card.append(childLinks(children, searching, session, open));
  return card;
}

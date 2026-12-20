const icons = {
  tools: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  text: 'M4 5h16M4 10h16M4 15h10M4 20h7',
  security: 'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6zM9 12l2 2 4-4',
  media: 'M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M16 8h.1',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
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

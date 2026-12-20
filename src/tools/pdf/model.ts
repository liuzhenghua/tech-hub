export const IMAGE_DRAG_TYPE = 'application/x-tech-hub-pdf-image';

export function draggedImageIndex(transfer: DataTransfer | null) {
  if (!transfer || transfer.files.length) return;
  const value = transfer.getData(IMAGE_DRAG_TYPE);
  if (/^\d+$/.test(value)) return Number(value);
}

// A preview can select pages before their thumbnails have arrived.
export function selectAllPages(total: number, checked: boolean) {
  const selected = new Set<number>();
  if (checked) {
    for (let page = 1; page <= total; page++) selected.add(page);
  }
  return selected;
}

export function selectionState(total: number, selected: ReadonlySet<number>) {
  return {
    checked: total > 0 && selected.size === total,
    indeterminate: selected.size > 0 && selected.size < total,
    label: total ? `已选 ${selected.size} / ${total} 页` : '未选择页面',
  };
}

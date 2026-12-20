import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  draggedImageIndex,
  IMAGE_DRAG_TYPE,
  selectAllPages,
  selectionState,
} from '../src/tools/pdf/model';

test('PDF selection uses the document total even before thumbnails finish', () => {
  const selected = selectAllPages(4, true);
  assert.deepEqual([...selected], [1, 2, 3, 4]);
  assert.deepEqual(selectionState(4, selected), {
    checked: true,
    indeterminate: false,
    label: '已选 4 / 4 页',
  });
  selected.delete(4);
  assert.deepEqual(selectionState(4, selected), {
    checked: false,
    indeterminate: true,
    label: '已选 3 / 4 页',
  });
  const cleared = selectAllPages(4, false);
  assert.equal(cleared.size, 0);
  assert.equal(selectionState(4, cleared).indeterminate, false);
  assert.equal(selectionState(0, cleared).checked, false);
});

test('only internal image row drops reorder PDF pages', () => {
  function transfer(data: Record<string, string>, files: File[] = []) {
    return {
      files,
      getData: (type: string) => data[type] ?? '',
    } as unknown as DataTransfer;
  }
  const external = new File(['image'], 'external.png', { type: 'image/png' });
  assert.equal(draggedImageIndex(transfer({}, [external])), undefined);
  assert.equal(draggedImageIndex(transfer({ 'text/plain': '0' })), undefined);
  const internal = { [IMAGE_DRAG_TYPE]: '0' };
  assert.equal(draggedImageIndex(transfer(internal, [external])), undefined);
  assert.equal(draggedImageIndex(transfer(internal)), 0);
  assert.equal(draggedImageIndex(transfer({ [IMAGE_DRAG_TYPE]: '2' })), 2);
  for (const value of ['', ' ', '-1', '0.5']) {
    assert.equal(
      draggedImageIndex(transfer({ [IMAGE_DRAG_TYPE]: value })),
      undefined,
    );
  }
});

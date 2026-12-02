export function createHistory<T>() {
  const edits: T[] = [];
  let cursor = 0;

  return {
    get canUndo() {
      return cursor > 0;
    },
    get canRedo() {
      return cursor < edits.length;
    },
    apply(edit: T) {
      edits.splice(cursor);
      edits.push(edit);
      cursor++;
    },
    move(step: -1 | 1) {
      const next = cursor + step;
      if (next < 0 || next > edits.length) return false;
      cursor = next;
      return true;
    },
    replay(draw: (edit: T) => void) {
      edits.slice(0, cursor).forEach(draw);
    },
    reset() {
      cursor = 0;
      edits.length = 0;
    },
  };
}

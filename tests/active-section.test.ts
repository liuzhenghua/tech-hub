import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackActiveSection } from '../src/documents/active-section';

function fixture() {
  const frames = new Map<number, () => void>();
  let nextFrame = 0;
  let resizeBody: () => void;
  let disconnected = false;
  let measurements = 0;
  const view = Object.assign(new EventTarget(), {
    scrollY: 0,
    margin: 72,
    getComputedStyle: () => ({ scrollMarginTop: `${view.margin}px` }),
    requestAnimationFrame(callback: () => void) {
      frames.set(++nextFrame, callback);
      return nextFrame;
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
    ResizeObserver: class {
      constructor(callback: () => void) {
        resizeBody = callback;
      }
      observe() {}
      disconnect() {
        disconnected = true;
      }
    },
  });
  const root = { scrollHeight: 2000, clientHeight: 800 };
  const doc = Object.assign(new EventTarget(), {
    documentElement: root,
    defaultView: view,
  });
  const headings = [200, 600, 900, 1580].map((top) => ({
    top,
    hidden: false,
    getClientRects() {
      measurements++;
      return this.hidden ? [] : [{ top: this.top - view.scrollY }];
    },
  }));
  const indices: number[] = [];
  const stop = trackActiveSection(
    { ownerDocument: doc } as unknown as HTMLElement,
    headings as unknown as HTMLElement[],
    (index) => indices.push(index),
  );
  return {
    view,
    root,
    doc,
    headings,
    indices,
    frames,
    stop,
    measurements: () => measurements,
    disconnected: () => disconnected,
    resizeBody: () => resizeBody(),
    scroll(y: number) {
      view.scrollY = y;
      view.dispatchEvent(new Event('scroll'));
    },
    flush() {
      for (const callback of frames.values()) callback();
      frames.clear();
    },
  };
}

test('scrolling follows the CSS heading offset and coalesces jumps without remeasuring headings', (t) => {
  const f = fixture();
  t.after(f.stop);
  f.flush();
  f.scroll(127.5);
  f.flush();
  f.scroll(540);
  f.scroll(950);
  assert.equal(f.frames.size, 1);
  f.flush();
  f.scroll(1000);
  f.flush();
  f.scroll(0);
  f.flush();
  assert.deepEqual(f.indices, [-1, 0, 2, -1]);
  assert.equal(f.measurements(), f.headings.length);
});

test('only a scrolled page selects a short final section at the bottom', (t) => {
  const f = fixture();
  t.after(f.stop);
  f.root.scrollHeight = f.root.clientHeight;
  f.flush();
  f.root.scrollHeight = 2000;
  f.scroll(1198);
  f.flush();
  f.scroll(1199.75);
  f.flush();
  assert.deepEqual(f.indices, [-1, 2, 3]);
});

test('content reflow, viewport changes and collapsed headings refresh the original outline index', (t) => {
  const f = fixture();
  t.after(f.stop);
  f.scroll(550);
  f.flush();
  f.headings[1].top = 660;
  f.resizeBody();
  f.flush();
  f.view.margin = 114;
  f.view.dispatchEvent(new Event('resize'));
  f.flush();
  f.headings[1].hidden = true;
  f.doc.dispatchEvent(new Event('toggle'));
  f.flush();
  f.scroll(900);
  f.flush();
  assert.deepEqual(f.indices, [1, 0, 1, 0, 2]);
});

test('clearing a document cancels pending tracking and ignores stale notifications', () => {
  const f = fixture();
  f.stop();
  assert.equal(f.disconnected(), true);
  f.scroll(550);
  f.view.dispatchEvent(new Event('resize'));
  f.doc.dispatchEvent(new Event('toggle'));
  f.resizeBody();
  assert.equal(f.frames.size, 0);
  f.flush();
  assert.deepEqual(f.indices, []);
});

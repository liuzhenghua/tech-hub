import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planMerge, straightenBranch } from '../src/mermaid-routes';

const decision = { left: 257, right: 382, top: 236.5, bottom: 279 };
// The "yes" branch in the document retention flowchart. The last 4 units
// between the path end and the next node are reserved for the arrowhead.
const step =
  'M337,279L337,294.375Q337,299 341.625,299L341.625,299Q346.25,299 346.25,303.625L346.25,374.5';

// Two labeled branches converge on adjacent ports of the same destination.
const left =
  'M302,279L302,292Q302,299 295,299L244.25,299Q237.25,299 237.25,306L237.25,328.75L237.25,612.75L237.25,639.625Q237.25,642.5 240.125,642.5L240.125,642.5Q243,642.5 243,645.375L243,678.5';
const middle =
  'M338.75,421L338.75,434Q338.75,441 331.75,441L281,441Q274,441 274,448L274,470.75L274,612.75L274,635.5Q274,642.5 267,642.5L266,642.5Q259,642.5 259,649.5L259,678.5';
const yes = { left: 267.5, right: 280.5, top: 539, bottom: 558.5 };

test('long branches keep their original arrow positions and move their labels with the vertical run', () => {
  const a = planMerge(left, {
    left: 230.75,
    right: 243.75,
    top: 468,
    bottom: 487.5,
  });
  const b = planMerge(middle, yes);
  assert.ok(a && b);
  assert.equal(
    a.path,
    'M302,279L302,292Q302,299 295,299L250,299Q243,299 243,306L243,678.5',
  );
  assert.equal(
    b.path,
    'M338.75,421L338.75,434Q338.75,441 331.75,441L266,441Q259,441 259,448L259,678.5',
  );
  assert.equal(237.25 + a.dx, 243);
  assert.equal(274 + b.dx, 259);
  assert.equal(planMerge(b.path, yes), undefined);
});

test('check clearance around both the straightened path and its shifted label', () => {
  const plan = planMerge(middle, yes);
  assert.ok(plan);
  assert.equal(
    plan.blockedBy({ left: 243, right: 243, top: 299, bottom: 678.5 }),
    false,
  );
  assert.equal(
    plan.blockedBy({ left: 275, right: 387, top: 662.5, bottom: 662.5 }),
    false,
  );
  assert.equal(
    plan.blockedBy({ left: 250, right: 254, top: 540, bottom: 555 }),
    true,
  );
  assert.equal(
    plan.blockedBy({ left: 253, right: 263, top: 480, bottom: 480 }),
    true,
  );
});

test('preserve wider turns, detours, and labels already offset from their path', () => {
  assert.equal(planMerge(middle.replaceAll('259,', '235,'), yes), undefined);
  assert.equal(
    planMerge(middle.replace('L274,470.75', 'L272,470.75'), yes),
    undefined,
  );
  assert.equal(planMerge(middle, { ...yes, left: 280, right: 293 }), undefined);
  assert.equal(
    planMerge(middle.replace('L259,678.5', 'L259,610'), yes),
    undefined,
  );
});

test('short Mermaid steps align to the existing arrow and label', () => {
  const label = { left: 339.75, right: 352.75, top: 326, bottom: 345.5 };
  const straight = straightenBranch(step, [decision], [label]);
  assert.equal(straight, 'M346.25,279L346.25,374.5');
  assert.equal(straightenBranch(straight, [decision], []), straight);
  const last =
    'M437,563L437,579.125Q437,583 440.875,583L440.875,583Q444.75,583 444.75,586.875L444.75,678.5';
  assert.equal(
    straightenBranch(
      last,
      [{ left: 327, right: 497, top: 520.5, bottom: 563 }],
      [],
    ),
    'M444.75,563L444.75,678.5',
  );
});

test('leftward branches move along the flat side of the source only', () => {
  const horizontal = 'M150,60L134,60Q130,60 130,56L130,56Q130,52 126,52L40,52';
  const source = { left: 150, right: 216, top: 40, bottom: 80 };
  assert.equal(straightenBranch(horizontal, [source], []), 'M150,52L40,52');
  assert.equal(
    straightenBranch(horizontal, [{ ...source, top: 45 }], []),
    horizontal,
  );
});

test('nearby labels, paths, nodes and rounded corners prevent straightening', () => {
  const nearby = { left: 345, right: 355, top: 291, bottom: 305 };
  assert.equal(straightenBranch(step, [decision], [nearby]), step);
  assert.equal(straightenBranch(step, [decision, nearby], []), step);
  assert.equal(straightenBranch(step, [{ ...decision, right: 353 }], []), step);
  assert.equal(straightenBranch(step, [], []), step);
});

test('preserve wide forks, reversals, line hops and unfamiliar SVG commands', () => {
  for (const d of [
    step.replaceAll('346.25', '365'),
    step.replace('374.5', '280'),
    step.replace('374.5', '320'),
    step.replace(
      'L346.25,374.5',
      'L346.25,310A4,4 0 0 1 346.25,318L346.25,374.5',
    ),
    'M337,279C337,290 346,300 346,374',
    '',
  ])
    assert.equal(straightenBranch(d, [decision], []), d);
});

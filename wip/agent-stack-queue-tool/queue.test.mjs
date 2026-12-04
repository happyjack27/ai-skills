import { deepStrictEqual, throws } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { add } from './queue.mjs';

const task = (id) => ({ id, label: id });
const list = (mode, tasks) => ({ mode, tasks });

test('next follows the anchor and its subtree, including when an earlier task is waiting', () => {
  const waiting = { ...task('wait'), waiting: 'Access restored' };
  const active = { ...task('active'), children: list('serial', [task('verify')]) };
  const tree = list('serial', [waiting, active, task('backlog')]);
  const updated = add(tree, { anchor: 'active', level: 'sibling', position: 'next', task: task('notify') });
  deepStrictEqual(updated.tasks, [waiting, active, task('notify'), task('backlog')]);
  deepStrictEqual(tree.tasks, [waiting, active, task('backlog')]);
});

test('head adds a child and parent tail appends alongside the parent', () => {
  const tree = list('serial', [task('fix'), task('backlog')]);
  const withChild = add(tree, { anchor: 'fix', level: 'child', position: 'head', task: task('verify') });
  const updated = add(withChild, { anchor: 'verify', level: 'parent', position: 'tail', task: task('follow-up') });
  deepStrictEqual(updated, list('serial', [
    { ...task('fix'), children: list('serial', [task('verify')]) },
    task('backlog'),
    task('follow-up'),
  ]));
});

test('parallel children append and reject preemption or next', () => {
  const tree = list('serial', [{ ...task('investigate'), children: list('parallel', [task('service-a')]) }]);
  const request = { anchor: 'service-a', level: 'sibling', task: task('service-b') };
  const updated = add(tree, { ...request, position: 'tail' });
  deepStrictEqual(updated.tasks[0].children.tasks, [task('service-a'), task('service-b')]);
  for (const position of ['head', 'next']) {
    throws(() => add(tree, { ...request, position }), /tail only/);
  }
});

test('an empty tree can start at root and rejects duplicate or unknown anchors', () => {
  const updated = add(list('serial', []), {
    anchor: null, level: 'sibling', position: 'head', task: task('first'),
  });
  deepStrictEqual(updated.tasks, [task('first')]);
  throws(() => add(updated, {
    anchor: 'first', level: 'sibling', position: 'tail', task: task('first'),
  }), /unique ID/);
  throws(() => add(updated, {
    anchor: 'missing', level: 'child', position: 'head', task: task('second'),
  }), /Unknown anchor/);
});

test('each serial placement is repeatable and preserves the original tree', () => {
  const tree = list('serial', [
    {
      ...task('parent'),
      children: list('serial', [
        { ...task('active'), children: list('serial', [task('verify')]) },
        task('later'),
      ]),
    },
    task('backlog'),
  ]);
  const cases = [
    ['child', 'head', [0, 0, 0]],
    ['child', 'tail', [0, 0, 1]],
    ['sibling', 'head', [0, 0]],
    ['sibling', 'next', [0, 1]],
    ['sibling', 'tail', [0, 2]],
    ['parent', 'head', [0]],
    ['parent', 'tail', [2]],
  ];
  const original = structuredClone(tree);
  for (const [level, position, path] of cases) {
    const request = { anchor: 'active', level, position, task: task('new') };
    const updated = add(tree, request);
    let items = updated.tasks;
    for (const index of path.slice(0, -1)) {
      items = items[index].children.tasks;
    }
    deepStrictEqual(items[path.at(-1)], task('new'));
    deepStrictEqual(add(tree, request), updated);
  }
  deepStrictEqual(tree, original);
});

test('a separate CLI process returns exactly the result of the queue function', () => {
  const tree = list('serial', [task('active')]);
  const request = { anchor: 'active', level: 'sibling', position: 'next', task: task('follow-up') };
  const cli = fileURLToPath(new URL('./raw-test-cli.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, 'add'], {
    input: JSON.stringify({ tree, ...request }),
    encoding: 'utf8',
  });
  deepStrictEqual(result.status, 0);
  deepStrictEqual(result.stderr, '');
  deepStrictEqual(JSON.parse(result.stdout), { tree: add(tree, request) });
});

test('the CLI exits nonzero for rejected insertions and emits no result', () => {
  const cli = fileURLToPath(new URL('./raw-test-cli.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, 'add'], {
    input: JSON.stringify({
      tree: list('serial', [task('active')]),
      anchor: 'active',
      level: 'parent',
      position: 'head',
      task: task('new'),
    }),
    encoding: 'utf8',
  });
  deepStrictEqual(result.status, 1);
  deepStrictEqual(result.stdout, '');
  deepStrictEqual(JSON.parse(result.stderr), { error: 'Level is unavailable for this anchor: parent' });
});

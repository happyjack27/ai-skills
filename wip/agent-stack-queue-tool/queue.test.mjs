import { deepStrictEqual, throws } from 'node:assert/strict';
import { test } from 'node:test';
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

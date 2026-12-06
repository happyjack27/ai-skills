import { deepStrictEqual, equal, throws } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { addWaitFor, checkpoint, clearWaitFor, removeWaitFor, retire, unblock, wait, waitFor } from './queue.mjs';

const task = (id, fields = {}) => ({ id, label: id, ...fields });
const list = (mode, tasks) => ({ mode, tasks });

test('checkpoint preserves links and updates a task without changing the tree', () => {
  const todo = list('serial', [task('investigate')]);
  const updated = checkpoint(todo, {
    id: 'investigate',
    result: '[findings](findings.md)',
    nextAction: 'Compare findings',
    contextLinks: ['context.md'],
  });
  deepStrictEqual(updated.tasks[0].checkpoint, {
    result: '[findings](findings.md)',
    nextAction: 'Compare findings',
    contextLinks: ['context.md'],
  });
  deepStrictEqual(todo.tasks[0], task('investigate'));
  throws(() => checkpoint(todo, { id: 'missing', result: 'none' }), /Unknown task/);
});

test('wait and unblock preserve task labels and clear the waiting marker', () => {
  const todo = list('serial', [task('investigate')]);
  const blocked = wait(todo, 'investigate', 'Access returns');
  equal(blocked.tasks[0].waiting, 'Access returns');
  const resumed = unblock(blocked, { id: 'investigate' });
  equal(resumed.tasks[0].waiting, undefined);
  deepStrictEqual(resumed.tasks[0], task('investigate'));
  throws(() => wait(todo, { id: 'investigate', condition: ' ' }), /wait condition/);
});

test('waitFor names multiple dependencies and rejects cycles', () => {
  const todo = list('serial', [
    task('a'),
    task('b'),
    task('c'),
  ]);
  const blocked = waitFor(todo, { id: 'c', waitFor: ['a', 'b'] });
  deepStrictEqual(blocked.tasks[2].waitFor, ['a', 'b']);
  throws(() => waitFor(todo, { id: 'a', waitFor: ['a'] }), /itself/);
  throws(() => waitFor(todo, { id: 'a', waitFor: ['missing'] }), /Unknown dependency/);

  const cycle = waitFor(todo, { id: 'a', waitFor: ['b'] });
  throws(() => waitFor(cycle, { id: 'b', waitFor: ['a'] }), /cycle/);
  throws(() => waitFor(todo, { id: 'c', waitFor: ['a', 'a'] }), /distinct/);
});

test('dependencies can be added, removed and cleared dynamically', () => {
  const todo = list('serial', [task('a'), task('b'), task('c')]);
  const added = addWaitFor(todo, { id: 'c', waitFor: ['a', 'b'] });
  deepStrictEqual(added.tasks[2].waitFor, ['a', 'b']);
  const removed = removeWaitFor(added, { id: 'c', waitFor: ['a'] });
  deepStrictEqual(removed.tasks[2].waitFor, ['b']);
  const cleared = clearWaitFor(removed, { id: 'c' });
  equal(cleared.tasks[2].waitFor, undefined);
});

test('dependencies carry required state, timeout and condition metadata', () => {
  const todo = list('serial', [task('a'), task('b')]);
  const blocked = waitFor(todo, {
    id: 'b',
    waitFor: ['a'],
    requiredState: 'Done',
    timeoutAt: '2026-12-31T00:00:00Z',
    waitCondition: 'Publish window closes',
  });
  deepStrictEqual({
    waitFor: blocked.tasks[1].waitFor,
    waitState: blocked.tasks[1].waitState,
    waitUntil: blocked.tasks[1].waitUntil,
    waitCondition: blocked.tasks[1].waitCondition,
  }, {
    waitFor: ['a'],
    waitState: 'Done',
    waitUntil: '2026-12-31T00:00:00Z',
    waitCondition: 'Publish window closes',
  });
  throws(() => waitFor(todo, { id: 'b', waitFor: ['a'], requiredState: 'Closed' }), /requiredState/);
  throws(() => waitFor(todo, { id: 'b', waitFor: ['a'], timeoutAt: 'never' }), /waitUntil/);
});

test('retire moves one task to Done once and preserves parent paths and list modes', () => {
  const todo = list('serial', [
    task('investigate', {
      children: list('parallel', [task('service-a'), task('service-b')]),
    }),
  ]);
  todo.tasks[0].children.tasks = [task('service-a')];
  const done = list('serial', []);
  const first = retire(todo, done, {
    id: 'service-a',
    result: '[result](service-a.md)',
  });
  equal(first.todo.tasks[0].children.tasks.length, 0);
  equal(first.done.tasks[0].id, 'investigate');
  equal(first.done.tasks[0].children.mode, 'parallel');
  deepStrictEqual(first.done.tasks[0].children.tasks, [
    task('service-a', { result: '[result](service-a.md)' }),
  ]);
  throws(() => retire(first.todo, first.done, { id: 'missing' }), /Unknown task/);
  throws(() => retire(todo, done, { id: 'investigate' }), /unfinished children/);
});

test('retire rejects waiting tasks and the CLI performs operations separately', () => {
  const todo = list('serial', [task('waiting', { waiting: 'Access returns' })]);
  throws(() => retire(todo, list('serial', []), 'waiting', 'done'), /waiting task/);

  const cli = fileURLToPath(new URL('./raw-test-cli.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, 'wait'], {
    input: JSON.stringify({ tree: list('serial', [task('investigate')]), id: 'investigate', condition: 'Access returns' }),
    encoding: 'utf8',
  });
  equal(result.status, 0);
  equal(result.stderr, '');
  equal(JSON.parse(result.stdout).tree.tasks[0].waiting, 'Access returns');
});

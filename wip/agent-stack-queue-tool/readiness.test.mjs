import { deepStrictEqual, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { add } from './queue.mjs';
import { ready } from './readiness.mjs';

const task = (id, fields = {}) => ({ id, label: id, ...fields });
const list = (mode, tasks) => ({ mode, tasks });
const candidate = (path, action = 'run') => ({ id: path.at(-1), action, path });

test('serial work follows tree order and does not pass a runnable subtree', () => {
  const todo = list('serial', [
    task('diagnose', { children: list('serial', [task('trace'), task('verify')]) }),
    task('later', { independentOf: ['diagnose'] }),
  ]);
  deepStrictEqual(ready(todo), [candidate(['diagnose', 'trace'])]);
});

test('a blocked join can be bypassed only by explicit independence from all preceding open work', () => {
  const todo = list('serial', [
    task('diagnose', { children: list('serial', [
      task('investigate', { children: list('parallel', [
        task('service-b', { waiting: 'Restore access' }),
      ]) }),
      task('compare'),
    ]) }),
    task('publish'),
    task('unspecified', { independentOf: ['retired', 'diagnose', 'publish'] }),
    task('documentation', { independentOf: ['diagnose', 'publish', 'unspecified'] }),
  ]);

  const partial = structuredClone(todo);
  partial.tasks[2].independentOf = ['retired', 'diagnose'];
  deepStrictEqual(ready(partial), [candidate(['documentation'])]);
  const missingDependency = structuredClone(partial);
  missingDependency.tasks[3].independentOf = ['unknown', 'diagnose', 'publish'];
  deepStrictEqual(ready(missingDependency), []);
  missingDependency.tasks[3].independentOf = 'diagnose,publish,unspecified';
  deepStrictEqual(ready(missingDependency), []);
  deepStrictEqual(ready(todo), [candidate(['unspecified'])]);
});

test('nested parallel groups return independent candidates in depth-first tree order', () => {
  const todo = list('serial', [
    task('collect', { children: list('parallel', [
      task('staged', { children: list('serial', [task('prepare'), task('submit')]) }),
      task('nested', { children: list('parallel', [
        task('blocked', { waiting: 'Credentials' }),
        task('first'),
        task('second'),
      ]) }),
    ]) }),
    task('compare'),
  ]);

  const original = structuredClone(todo);
  deepStrictEqual(ready(todo), [
    candidate(['collect', 'staged', 'prepare']),
    candidate(['collect', 'nested', 'first']),
    candidate(['collect', 'nested', 'second']),
  ]);
  deepStrictEqual(todo, original);
});

test('the parent result check runs before dependent siblings and can be deferred by new children', () => {
  const todo = list('serial', [
    task('investigate', { children: list('parallel', []) }),
    task('compare'),
  ]);
  deepStrictEqual(ready(todo), [candidate(['investigate'], 'verify')]);

  const expanded = add(todo, {
    anchor: 'investigate', level: 'child', position: 'tail', task: task('new-check'),
  });
  deepStrictEqual(ready(expanded), [candidate(['investigate', 'new-check'])]);
  deepStrictEqual(ready(list('serial', [task('compare')])), [candidate(['compare'])]);
});

test('a waiting parent blocks even runnable children and empty parallel or serial parents need a result check', () => {
  const todo = list('serial', [task('collect', {
    waiting: 'Approval',
    children: list('parallel', [task('would-run')]),
  })]);
  deepStrictEqual(ready(todo), []);
  for (const mode of ['serial', 'parallel']) {
    deepStrictEqual(ready(list('serial', [
      task('collect', { children: list(mode, []) }),
    ])), [candidate(['collect'], 'verify')]);
  }
  deepStrictEqual(ready(list('serial', [])), []);
  throws(() => ready(list('parallel', [])), /root list must be serial/);
});

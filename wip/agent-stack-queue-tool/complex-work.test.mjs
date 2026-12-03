import { deepStrictEqual, equal, match } from 'node:assert/strict';
import test from 'node:test';
import { add, retire, wait, unblock } from './queue.mjs';
import { ready } from './readiness.mjs';

const task = (id, fields = {}) => ({ id, label: id, ...fields });
const list = (mode, tasks) => ({ mode, tasks });

test('complex interruption, wait, join, and independent work stay deterministic', () => {
  let todo = list('serial', [
    task('diagnose', {
      children: list('parallel', [
        task('service-a'),
        task('service-b'),
      ]),
    }),
    task('compare'),
  ]);
  let done = list('serial', []);

  deepStrictEqual(ready(todo), [
    { id: 'service-a', action: 'run', path: ['diagnose', 'service-a'] },
    { id: 'service-b', action: 'run', path: ['diagnose', 'service-b'] },
  ]);

  const first = retire(todo, done, { id: 'service-a', result: '[A result](a.md)' });
  todo = first.todo;
  done = first.done;
  todo = wait(todo, 'service-b', 'Restore access');
  todo = add(todo, {
    anchor: 'diagnose',
    level: 'sibling',
    position: 'next',
    task: { id: 'docs', label: 'Review documentation', independentOf: ['diagnose'] },
  });

  deepStrictEqual(ready(todo), [
    { id: 'docs', action: 'run', path: ['docs'] },
  ]);

  todo = unblock(todo, { id: 'service-b' });
  const second = retire(todo, done, { id: 'service-b', result: '[B result](b.md)' });
  todo = second.todo;
  done = second.done;
  deepStrictEqual(done.tasks[0].children.tasks.map(task => task.id), ['service-a', 'service-b']);
  match(done.tasks[0].children.tasks[0].result, /a\.md/);
  match(done.tasks[0].children.tasks[1].result, /b\.md/);

  const parent = retire(todo, done, { id: 'diagnose', result: '[Diagnosis](diagnosis.md)' });
  todo = parent.todo;
  done = parent.done;
  equal(done.tasks.find(task => task.id === 'diagnose').result, '[Diagnosis](diagnosis.md)');
  deepStrictEqual(ready(todo), [
    { id: 'docs', action: 'run', path: ['docs'] },
  ]);
});

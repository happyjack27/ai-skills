import { deepStrictEqual, equal, match } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./raw-test-cli.mjs', import.meta.url));

function run(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('read defaults to Todo and can retrieve Done links', () => {
  const file = fileURLToPath(new URL('./agents/build-task-tree.md', import.meta.url));
  const original = readFileSync(file, 'utf8');
  const { tree: todo } = run('read', file);
  const { tree: done } = run('read', file, 'Done');
  equal(todo.mode, 'serial');
  equal(done.mode, 'serial');
  const insertion = done.tasks
    .flatMap(task => task.children?.tasks ?? [])
    .find(task => /relative insertion/.test(task.label));
  match(insertion.label, /relative insertion/);
  match(insertion.label, /queue\.mjs/);
  equal(readFileSync(file, 'utf8'), original);
});

test('Markdown eligibility respects parallel waits, independent work, and joins', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'queue-cli-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'task.md');
  const heading = '# Integration failure\n\n## Todo\n\n';
  const first = '1. Diagnose <!-- id:diagnose -->\n';
  const parallel = '   1. Gather <!-- id:gather -->\n';
  const tail = '   1. Compare findings <!-- id:compare -->\n' +
    '1. Review documentation <!-- id:docs --> <!-- independent-of:diagnose -->\n';
  const done = '\n## Done\n';
  const eligible = (...lines) => {
    const content = lines.join('');
    writeFileSync(file, content, 'utf8');
    const { tasks } = run('ready', file);
    equal(readFileSync(file, 'utf8'), content);
    return tasks;
  };

  deepStrictEqual(eligible(heading, first, parallel,
    '      - Investigate A <!-- id:a -->\n',
    '      - Investigate B <!-- id:b --> [waiting] Access restored.\n',
    tail, done), [{ id: 'a', action: 'run', path: ['diagnose', 'gather', 'a'] }]);

  deepStrictEqual(eligible(heading, first, parallel,
    '      - Investigate B <!-- id:b --> [waiting] Access restored.\n',
    tail, done), [{ id: 'docs', action: 'run', path: ['docs'] }]);

  deepStrictEqual(eligible(heading, first,
    '   1. Gather <!-- id:gather --> <!-- children:parallel -->\n',
    tail, done), [{ id: 'gather', action: 'verify', path: ['diagnose', 'gather'] }]);

  deepStrictEqual(eligible(heading, first, tail, done),
    [{ id: 'compare', action: 'run', path: ['diagnose', 'compare'] }]);
});

test('malformed Markdown is rejected without changing the source', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'queue-cli-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'task.md');
  const malformed = '# Task\n\n## Todo\n\n1. First\n- Mixed root\n\n## Done\n';
  writeFileSync(file, malformed, 'utf8');
  const result = spawnSync(process.execPath, [cli, 'ready', file], { encoding: 'utf8' });
  equal(result.status, 1);
  equal(result.stdout, '');
  equal(typeof JSON.parse(result.stderr).error, 'string');
  equal(readFileSync(file, 'utf8'), malformed);
});

test('checkpoint, resume, wait, unblock and nested retirement persist across CLI processes', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'queue-lifecycle-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'task.md');
  writeFileSync(file, '# Project\n\n## Todo\n\n1. Parent <!-- id:parent -->\n   - Child <!-- id:child -->\n\n## Done\n', 'utf8');
  const call = (command, request) => {
    const result = spawnSync(process.execPath, [cli, command, file], {
      input: JSON.stringify(request), encoding: 'utf8',
    });
    equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  run('claim', file, 'run-a');
  let revision = 0;
  const mutate = (command, fields) => {
    const result = call(command, { run: 'run-a', revision, operationId: command + '-' + revision, ...fields });
    revision = result.revision;
  };
  const saved = {
    result: '[verified](result--one.md)',
    nextAction: 'Review the <output>',
    contextLinks: ['[context](context.md)'],
    externalAction: 'Check the outcome before retrying',
  };
  mutate('checkpoint', { id: 'child', ...saved });
  deepStrictEqual(run('read', file).tree.tasks[0].children.tasks[0].checkpoint, saved);
  mutate('wait', { id: 'child', condition: 'Access returns' });
  equal(run('read', file).tree.tasks[0].children.tasks[0].waiting, 'Access returns');
  mutate('unblock', { id: 'child' });
  deepStrictEqual(run('read', file).tree.tasks[0].children.tasks[0].checkpoint, saved);
  mutate('retire', { id: 'child', result: '[final](child-result.md)' });
  const done = run('read', file, 'Done').tree.tasks[0];
  equal(done.id, 'parent');
  equal(done.children.mode, 'parallel');
  equal(done.children.tasks[0].id, 'child');
  deepStrictEqual(done.children.tasks[0].checkpoint, saved);
  equal(done.children.tasks[0].result, '[final](child-result.md)');
  equal(run('read', file).tree.tasks[0].children.tasks.length, 0);
  mutate('retire', { id: 'parent', result: '[joined](parent-result.md)' });
  const completed = run('read', file, 'Done').tree.tasks[0];
  equal(completed.result, '[joined](parent-result.md)');
  equal(completed.children.tasks[0].result, '[final](child-result.md)');
  run('release', file, 'run-a');
});

test('invalid checkpoint or result leaves the file unchanged', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'queue-invalid-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'task.md');
  const content = '## Todo\n1. Task <!-- id:task -->\n## Done\n';
  writeFileSync(file, content);
  run('claim', file, 'run-a');
  for (const [command, fields] of [
    ['checkpoint', { id: 'task', contextLinks: 'not-an-array' }],
    ['retire', { id: 'task' }],
    ['wait', { id: 'task', condition: 'First line\n1. Injected task' }],
    ['add', { anchor: 'task', level: 'sibling', position: 'tail', task: { id: 'invalid id', label: 'New' } }],
  ]) {
    const result = spawnSync(process.execPath, [cli, command, file], {
      input: JSON.stringify({ run: 'run-a', revision: 0, operationId: command, ...fields }), encoding: 'utf8',
    });
    equal(result.status, 1);
    equal(readFileSync(file, 'utf8'), content);
  }
  run('release', file, 'run-a');
});

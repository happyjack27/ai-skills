import { deepStrictEqual, equal, match } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./queue-cli.mjs', import.meta.url));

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

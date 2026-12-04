import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { link, lstat, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./raw-test-cli.mjs', import.meta.url));
const store = new URL('./queue-store.mjs', import.meta.url).href;
const initial = '## Todo\n1. Parent <!-- id:parent -->\n   - First <!-- id:first -->\n   - Second <!-- id:second -->\n## Done\n';

async function fixture(t, contents = initial) {
  const dir = await mkdtemp(join(tmpdir(), 'queue-acceptance-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'tree.md');
  await writeFile(file, contents);
  return { dir, file };
}

function cliSync(args, input) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8', input: input === undefined ? undefined : JSON.stringify(input),
  });
}

function cliAsync(args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout, stderr }));
    child.stdin.end(input === undefined ? '' : JSON.stringify(input));
  });
}

test('independent processes race to claim and only the owner may mutate', async (t) => {
  const { file } = await fixture(t);
  const claims = await Promise.all(['agent-a', 'agent-b', 'agent-c', 'agent-d']
    .map(run => cliAsync(['claim', file, run])));
  const winners = claims.filter(result => result.code === 0);
  assert.equal(winners.length, 1, JSON.stringify(claims));
  const owner = JSON.parse(winners[0].stdout).run;
  const loser = ['agent-a', 'agent-b', 'agent-c', 'agent-d'].find(run => run !== owner);
  const request = { run: loser, revision: 0, operationId: 'loser', id: 'first', condition: 'Approval' };
  assert.notEqual(cliSync(['wait', file], request).status, 0);
  assert.equal(await readFile(file, 'utf8'), initial);
  assert.equal(cliSync(['release', file, owner]).status, 0);
});

test('concurrent processes at one revision cannot both commit', async (t) => {
  const { file } = await fixture(t);
  assert.equal(cliSync(['claim', file, 'owner']).status, 0);
  const writes = await Promise.all(Array.from({ length: 6 }, (_, index) =>
    cliAsync(['add', file], {
      run: 'owner', revision: 0, operationId: 'op-' + index,
      anchor: null, level: 'sibling', position: 'tail', task: { id: 'new-' + index, label: 'New ' + index },
    })));
  assert.equal(writes.filter(result => result.code === 0).length, 1, JSON.stringify(writes));
  const tree = JSON.parse(cliSync(['read', file]).stdout).tree;
  assert.equal(tree.tasks.filter(task => task.id.startsWith('new-')).length, 1);
  assert.equal(cliSync(['release', file, 'owner']).status, 0);
});

test('persisted complex work resumes after interruption and joins both results', async (t) => {
  const contents = [
    '# Project', '', '## Todo', '',
    '1. Diagnose <!-- id:diagnose -->',
    '   1. Gather <!-- id:gather -->',
    '      - Investigate A <!-- id:a -->',
    '      - Investigate B <!-- id:b -->',
    '   1. Compare findings <!-- id:compare -->',
    '1. Review docs <!-- id:docs --> <!-- independent-of:diagnose -->',
    '', '## Done', '',
  ].join('\n');
  const { file } = await fixture(t, contents);
  const call = (command, input, ...args) => {
    const result = cliSync([command, file, ...args], input);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  call('claim', undefined, 'owner');
  let revision = 0;
  const mutate = (command, args) => {
    const output = call(command, {
      run: 'owner', revision, operationId: command + '-' + revision, ...args,
    });
    revision = output.revision;
  };
  const readyIds = () => call('ready').tasks.map(task => [task.id, task.action]);
  assert.deepEqual(readyIds(), [['a', 'run'], ['b', 'run']]);
  mutate('retire', { id: 'a', result: '[A](a.md)' });
  mutate('wait', { id: 'b', condition: 'Access restored' });
  assert.deepEqual(readyIds(), [['docs', 'run']]);
  mutate('checkpoint', { id: 'docs', nextAction: 'Review documentation', contextLinks: ['[notes](notes.md)'] });
  mutate('add', { anchor: 'docs', level: 'child', position: 'head', task: { id: 'urgent', label: 'Urgent task' } });
  assert.deepEqual(readyIds(), [['urgent', 'run']]);
  mutate('retire', { id: 'urgent', result: '[urgent](urgent.md)' });
  assert.deepEqual(readyIds(), [['docs', 'verify']]);
  call('release', undefined, 'owner');
  call('claim', undefined, 'owner');
  const docs = call('read').tree.tasks.find(task => task.id === 'docs');
  assert.equal(docs.checkpoint.nextAction, 'Review documentation');
  assert.deepEqual(readyIds(), [['docs', 'verify']]);
  mutate('retire', { id: 'docs', result: '[docs](docs.md)' });
  assert.deepEqual(readyIds(), []);
  mutate('unblock', { id: 'b' });
  assert.deepEqual(readyIds(), [['b', 'run']]);
  mutate('retire', { id: 'b', result: '[B](b.md)' });
  assert.deepEqual(readyIds(), [['gather', 'verify']]);
  const doneBeforeJoin = call('read', undefined, 'Done').tree;
  const gathered = doneBeforeJoin.tasks.find(task => task.id === 'diagnose').children.tasks[0];
  assert.deepEqual(gathered.children.tasks.map(task => task.result), ['[A](a.md)', '[B](b.md)']);
  mutate('retire', { id: 'gather', result: '[checked](checked.md)' });
  assert.deepEqual(readyIds(), [['compare', 'run']]);
  mutate('retire', { id: 'compare', result: '[comparison](compare.md)' });
  assert.deepEqual(readyIds(), [['diagnose', 'verify']]);
  mutate('retire', { id: 'diagnose', result: '[diagnosis](diagnosis.md)' });
  assert.deepEqual(call('read').tree.tasks, []);
  const done = call('read', undefined, 'Done').tree;
  assert.equal(done.tasks.filter(task => task.id === 'diagnose').length, 1);
  assert.equal(done.tasks.filter(task => task.id === 'docs').length, 1);
  call('release', undefined, 'owner');
});

test('retrying a committed operation with the original revision returns its result', async (t) => {
  const { file } = await fixture(t);
  assert.equal(cliSync(['claim', file, 'owner']).status, 0);
  const request = { run: 'owner', revision: 0, operationId: 'wait-1', id: 'first', condition: 'Approval' };
  assert.equal(cliSync(['wait', file], request).status, 0);
  const retry = cliSync(['wait', file], request);
  assert.equal(retry.status, 0, retry.stderr);
  const replay = JSON.parse(retry.stdout);
  assert.equal(replay.replay, true);
  assert.equal(replay.text, await readFile(file, 'utf8'));
});

test('reusing an operation ID with different arguments is rejected', async (t) => {
  const { file } = await fixture(t);
  assert.equal(cliSync(['claim', file, 'owner']).status, 0);
  const request = { run: 'owner', revision: 0, operationId: 'shared', id: 'first', condition: 'Approval' };
  assert.equal(cliSync(['wait', file], request).status, 0);
  const reused = cliSync(['unblock', file], { run: 'owner', revision: 1, operationId: 'shared', id: 'first' });
  assert.notEqual(reused.status, 0, 'a different operation was reported as a successful replay');
  const changed = cliSync(['wait', file], { ...request, revision: 1, condition: 'Different approval' });
  assert.notEqual(changed.status, 0, 'different arguments were reported as a successful replay');
});

test('retiring children of an unnamed parent preserves one Done branch', async (t) => {
  const { file } = await fixture(t, '## Todo\n1. Parent\n   - First <!-- id:first -->\n   - Second <!-- id:second -->\n## Done\n');
  assert.equal(cliSync(['claim', file, 'owner']).status, 0);
  for (const [revision, id] of ['first', 'second'].entries()) {
    const result = cliSync(['retire', file], {
      run: 'owner', revision, operationId: id, id, result: id + ' complete',
    });
    assert.equal(result.status, 0, result.stderr);
  }
  const done = JSON.parse(cliSync(['read', file, 'Done']).stdout).tree;
  assert.equal(done.tasks.length, 1);
  assert.deepEqual(done.tasks[0].children.tasks.map(task => task.id), ['first', 'second']);
});

test('generated parent IDs avoid existing IDs and survive subsequent retirement', async (t) => {
  const text = '## Todo\n1. Parent\n   - Child <!-- id:child -->\n1. Existing <!-- id:task-todo-2 -->\n## Done\n';
  const { file } = await fixture(t, text);
  assert.equal(cliSync(['claim', file, 'owner']).status, 0);
  const child = cliSync(['retire', file], {
    run: 'owner', revision: 0, operationId: 'child', id: 'child', result: 'done',
  });
  assert.equal(child.status, 0, child.stderr);
  const todo = JSON.parse(cliSync(['read', file]).stdout).tree;
  assert.equal(todo.tasks[0].id, 'task-todo-2-1');
  const parent = cliSync(['retire', file], {
    run: 'owner', revision: 1, operationId: 'parent', id: todo.tasks[0].id, result: 'done',
  });
  assert.equal(parent.status, 0, parent.stderr);
  const done = JSON.parse(cliSync(['read', file, 'Done']).stdout).tree;
  assert.equal(done.tasks[0].children.tasks[0].id, 'child');
});

test('a symlink cannot bypass an existing tree claim', async (t) => {
  const { dir, file } = await fixture(t);
  const alias = join(dir, 'alias.md');
  await symlink(file, alias);
  assert.equal(cliSync(['claim', file, 'owner']).status, 0);
  const other = cliSync(['claim', alias, 'other']);
  assert.notEqual(other.status, 0, 'a second claim succeeded through the symlink');
  const updated = cliSync(['wait', alias], {
    run: 'owner', revision: 0, operationId: 'alias-wait', id: 'first', condition: 'Approval',
  });
  assert.equal(updated.status, 0, updated.stderr);
  assert.equal((await lstat(alias)).isSymbolicLink(), true);
  assert.equal(cliSync(['release', file, 'owner']).status, 0);
});

test('hard-linked trees are rejected rather than allowing separate locks', async (t) => {
  const { dir, file } = await fixture(t);
  await link(file, join(dir, 'hardlink.md'));
  const result = cliSync(['claim', file, 'owner']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /hard links/);
});

test('a killed writer can be safely recovered without losing the tree', { timeout: 10000 }, async (t) => {
  const { file } = await fixture(t);
  assert.equal(cliSync(['claim', file, 'owner']).status, 0);
  const script = `
    import { mutateTree } from ${JSON.stringify(store)};
    await mutateTree(process.argv[1], 'owner', 0, 'interrupted', async () => {
      process.stdout.write('locked\\n');
      await new Promise(() => {});
    });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, file], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  await once(child.stdout, 'data');
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  assert.equal(await readFile(file, 'utf8'), initial);
  const recovery = cliSync(['recover', file, '--confirmed-inactive']);
  assert.equal(recovery.status, 0, recovery.stderr);
  const retry = cliSync(['wait', file], {
    run: 'owner', revision: 0, operationId: 'interrupted', id: 'first', condition: 'Approval',
  });
  assert.equal(retry.status, 0, retry.stderr);
});

test('a crash after Markdown commit can recover the matching revision', { timeout: 10000 }, async (t) => {
  const { file } = await fixture(t);
  assert.equal(cliSync(['claim', file, 'owner']).status, 0);
  const first = cliSync(['wait', file], {
    run: 'owner', revision: 0, operationId: 'first', id: 'first', condition: 'Approval',
  });
  assert.equal(first.status, 0, first.stderr);
  const script = `
    import fs from 'node:fs/promises';
    import { syncBuiltinESMExports } from 'node:module';
    const rename = fs.rename;
    fs.rename = async (from, to) => {
      const result = await rename(from, to);
      if (to === process.argv[1]) {
        process.stdout.write('markdown-committed\\n');
        process.stdin.resume();
        await new Promise(() => {});
      }
      return result;
    };
    syncBuiltinESMExports();
    const { mutateTree } = await import(${JSON.stringify(store)});
    await mutateTree(process.argv[1], 'owner', 1, 'second', document => {
      document.todo.tasks[0].children.tasks[1].waiting = 'Approval';
    }, { command: 'wait', request: { id: 'second', condition: 'Approval' } });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, file], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  const [signal] = await once(child.stdout, 'data');
  assert.equal(signal.toString(), 'markdown-committed\n');
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  assert.match(await readFile(file, 'utf8'), /Second \[waiting\] Approval/);
  const revision = cliSync(['revision', file]);
  assert.equal(revision.status, 0, revision.stderr);
  assert.equal(JSON.parse(revision.stdout).revision, 2);
  const recovery = cliSync(['recover', file, '--confirmed-inactive']);
  assert.equal(recovery.status, 0, recovery.stderr);
  const retry = cliSync(['wait', file], {
    run: 'owner', revision: 1, operationId: 'second', id: 'second', condition: 'Approval',
  });
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(JSON.parse(retry.stdout).replay, true);
});

test('a crash after journaling but before Markdown commit leaves the old revision retryable', { timeout: 10000 }, async (t) => {
  const { file } = await fixture(t);
  assert.equal(cliSync(['claim', file, 'owner']).status, 0);
  const script = `
    import fs from 'node:fs/promises';
    import { syncBuiltinESMExports } from 'node:module';
    const rename = fs.rename;
    fs.rename = async (from, to) => {
      if (to === process.argv[1]) {
        process.stdout.write('journaled\\n');
        process.stdin.resume();
        await new Promise(() => {});
      }
      return rename(from, to);
    };
    syncBuiltinESMExports();
    const { mutateTree } = await import(${JSON.stringify(store)});
    await mutateTree(process.argv[1], 'owner', 0, 'wait', document => {
      document.todo.tasks[0].children.tasks[0].waiting = 'Approval';
    }, { command: 'wait', request: { id: 'first', condition: 'Approval' } });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, file], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  const [signal] = await once(child.stdout, 'data');
  assert.equal(signal.toString(), 'journaled\n');
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  assert.equal(await readFile(file, 'utf8'), initial);
  assert.equal(JSON.parse(cliSync(['revision', file]).stdout).revision, 0);
  const recovery = cliSync(['recover', file, '--confirmed-inactive']);
  assert.equal(recovery.status, 0, recovery.stderr);
  const retry = cliSync(['wait', file], {
    run: 'owner', revision: 0, operationId: 'wait', id: 'first', condition: 'Approval',
  });
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(JSON.parse(retry.stdout).revision, 1);
  assert.equal(JSON.parse(retry.stdout).replay, false);
});

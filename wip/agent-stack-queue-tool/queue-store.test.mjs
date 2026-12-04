import { deepStrictEqual, equal, match, rejects } from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { add } from './queue.mjs';
import { claimTree, getRevision, mutateTree, recoverTree, releaseTree, verifyClaim } from './queue-store.mjs';

const tree = '# Example\n\n## Todo\n\n1. One <!-- id:one -->\n\n## Done\n';

test('claim ownership and expected revision gate mutations', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'queue-store-'));
  const file = join(directory, 'tree.md');
  await writeFile(file, tree, 'utf8');
  await testClaimFlow(file);
  await rm(directory, { recursive: true, force: true });
});

async function testClaimFlow(file) {
  const first = await claimTree(file, 'run-a');
  equal(first.revision, 0);
  equal((await claimTree(file, 'run-a')).revision, 0);
  await rejects(verifyClaim(file, 'run-b', 0), /not claimed/);
  await rejects(claimTree(file, 'run-b'), /claimed by run/);
  await rejects(claimTree(file, 'run-b', { force: true }), /Forced claim is unsafe/);
  await rejects(mutateTree(file, 'run-a', undefined, 'op', () => {}), /revision is required/);
  await rejects(mutateTree(file, 'run-a', 0, undefined, () => {}), /operation ID is required/);

  const identity = { command: 'add', task: 'two' };
  const mutated = await mutateTree(file, 'run-a', 0, 'op-1', document => {
    document.todo = add(document.todo, {
      anchor: 'one',
      level: 'sibling',
      position: 'next',
      task: { id: 'two', label: 'Two' },
    });
  }, identity);
  equal(mutated.revision, 1);
  equal(mutated.replay, false);
  match(await readFile(file, 'utf8'), /Two/);

  const replay = await mutateTree(file, 'run-a', 1, 'op-1', () => {
    throw new Error('A replay must not execute');
  }, identity);
  equal(replay.replay, true);
  equal(replay.revision, 1);
  await rejects(verifyClaim(file, 'run-a', 0), /Stale file revision/);
  equal(await getRevision(file), 1);
  await releaseTree(file, 'run-a');
  await rejects(releaseTree(file, 'run-a'), /not claimed/);
}

test('reclaiming and stale owners cannot mutate the tree', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'queue-store-'));
  const file = join(directory, 'tree.md');
  await writeFile(file, tree, 'utf8');
  await claimTree(file, 'old-run');
  await releaseTree(file, 'old-run');
  await claimTree(file, 'new-run');
  await rejects(mutateTree(file, 'old-run', 0, 'op-old', () => {}), /not claimed/);
  await releaseTree(file, 'new-run');
  await rm(directory, { recursive: true, force: true });
});

test('the CLI claim and file mutation sequence persists Markdown end to end', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'queue-cli-store-'));
  const file = join(directory, 'tree.md');
  await writeFile(file, tree, 'utf8');
  const cli = fileURLToPath(new URL('./raw-test-cli.mjs', import.meta.url));
  const runCli = (args, input) => spawnSync(process.execPath, [cli, ...args], {
    input: input ? JSON.stringify(input) : undefined,
    encoding: 'utf8',
  });

  let result = runCli(['claim', file, 'run-a']);
  equal(result.status, 0);
  result = runCli(['add', file], {
    run: 'run-a',
    revision: 0,
    operationId: 'op-add',
    anchor: 'one',
    level: 'sibling',
    position: 'next',
    task: { id: 'two', label: 'Two' },
  });
  equal(result.status, 0);
  match(await readFile(file, 'utf8'), /Two/);
  equal(await getRevision(file), 1);
  result = runCli(['release', file, 'run-a']);
  equal(result.status, 0);
  await rm(directory, { recursive: true, force: true });
});

test('a concurrent process cannot write or release while a transaction is in progress', { timeout: 10000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'queue-race-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'tree.md');
  await writeFile(file, tree, 'utf8');
  await claimTree(file, 'run-a');

  const store = new URL('./queue-store.mjs', import.meta.url).href;
  const queue = new URL('./queue.mjs', import.meta.url).href;
  const script = `
    import { mutateTree } from ${JSON.stringify(store)};
    import { add } from ${JSON.stringify(queue)};
    await mutateTree(process.argv[1], 'run-a', 0, 'first', async document => {
      process.stdout.write('locked\\n');
      await new Promise(resolve => process.stdin.once('data', resolve));
      document.todo = add(document.todo, {
        anchor: 'one', level: 'sibling', position: 'tail', task: { id: 'first', label: 'First' },
      });
    });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, file], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  const [signal] = await once(child.stdout, 'data');
  equal(signal.toString(), 'locked\n');
  await rejects(mutateTree(file, 'run-a', 0, 'second', () => {}), /transaction is locked/);
  await rejects(releaseTree(file, 'run-a'), /transaction is locked/);
  await rejects(claimTree(file, 'run-b'), /transaction is locked/);
  await rejects(recoverTree(file, true), /still running/);
  const exited = once(child, 'exit');
  child.stdin.end('continue\n');
  const [code] = await exited;
  equal(code, 0);
  match(await readFile(file, 'utf8'), /id:first/);
  await rejects(mutateTree(file, 'run-a', 0, 'second', () => {}), /Stale file revision/);
  await releaseTree(file, 'run-a');
});

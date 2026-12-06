import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { callAgentTool } from './agent-api.mjs';

async function fixture(t, text = '## Todo\n1. Parent\n## Done\n') {
  const dir = await mkdtemp(join(tmpdir(), 'task-agent-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'tree.md');
  await writeFile(file, text);
  return file;
}

test('coordinator opens, places tasks, retries safely, and completes a parallel join', async (t) => {
  const file = await fixture(t);
  const call = (name, args) => callAgentTool('tree_' + name, { file, ...args });
  const opened = await call('open', { requestId: 'session-1' });
  const run = opened.run;
  const parent = opened.tree.tasks[0].id;
  assert.match(parent, /^task-/);
  assert.doesNotMatch(parent, /^~/);
  assert.match(await readFile(file, 'utf8'), new RegExp('id:' + parent));
  assert.equal((await call('open', { requestId: 'session-1' })).run, run);
  await assert.rejects(call('open', { requestId: 'session-2' }), /claimed/);

  const firstRequest = { run, requestId: 'add-a', parentId: parent, label: 'A', childrenMode: 'parallel' };
  const first = await call('add', firstRequest);
  assert.equal(first.replay, false);
  await assert.rejects(call('add', { ...firstRequest, requestId: 'session-1' }), /already used to open/);
  assert.ok(!Object.hasOwn(first, 'text'));
  const second = await call('add', { run, requestId: 'add-b', parentId: parent, label: 'B' });
  const retry = await call('add', firstRequest);
  assert.equal(retry.replay, true);
  assert.equal(retry.id, first.id);
  assert.equal(retry.revision, second.revision);
  assert.deepEqual(retry.ready.map(task => task.id), [first.id, second.id]);
  await assert.rejects(call('add', { ...firstRequest, label: 'Different' }), /different or unverifiable/);
  await assert.rejects(call('add', {
    run, requestId: 'invalid-placement', parentId: parent, label: 'C', before: first.id,
  }), /only support appending/);

  await call('complete', { run, requestId: 'complete-a', id: first.id, result: 'A checked' });
  await call('wait', { run, requestId: 'wait-b', id: second.id, condition: 'Access restored' });
  assert.deepEqual((await call('read', { run })).ready, []);
  await assert.rejects(call('complete', {
    run, requestId: 'early-parent', id: parent, result: 'Done',
  }), /unfinished children/);
  await call('unblock', { run, requestId: 'unblock-b', id: second.id });
  await call('complete', { run, requestId: 'complete-b', id: second.id, result: 'B checked' });
  assert.deepEqual((await call('read', { run })).ready.map(task => task.action), ['verify']);
  await call('complete', { run, requestId: 'complete-parent', id: parent, result: 'Both checked' });
  const done = await call('read', { run, section: 'Done' });
  assert.deepEqual(done.tree.tasks[0].children.tasks.map(task => task.result), ['A checked', 'B checked']);
  await call('close', { run });
  assert.equal((await call('close', { run })).replay, true);
  await assert.rejects(call('open', { requestId: 'session-1' }), /already closed/);
  await assert.rejects(call('open', { requestId: 'add-a' }), /already used for a mutation/);
  const next = await call('open', { requestId: 'session-2' });
  await assert.rejects(call('add', { ...firstRequest, run: next.run }), /different or unverifiable/);
  await call('close', { run: next.run });
});

test('serial placement and explicit independence are checked against the selected parent', async (t) => {
  const file = await fixture(t, '## Todo\n1. A <!-- id:a -->\n1. B <!-- id:b -->\n## Done\n');
  const call = (name, args) => callAgentTool('tree_' + name, { file, ...args });
  const { run } = await call('open', { requestId: 'session' });
  const base = { run, parentId: null };
  const first = await call('add', { ...base, requestId: 'first', label: 'First', before: 'a' });
  const middle = await call('add', { ...base, requestId: 'middle', label: 'Middle', after: 'a' });
  const last = await call('add', { ...base, requestId: 'last', label: 'Last', independentOf: ['a', 'b', first.id, middle.id] });
  const tree = (await call('read', { run })).tree;
  assert.deepEqual(tree.tasks.map(task => task.id), [first.id, 'a', middle.id, 'b', last.id]);
  await assert.rejects(call('complete', { run, requestId: 'out-of-order', id: 'b', result: 'Done' }), /not ready/);
  await assert.rejects(call('add', { ...base, requestId: 'wrong', label: 'Wrong', before: 'a', independentOf: ['b'] }), /preceding siblings/);
  await assert.rejects(call('add', { ...base, requestId: 'both', label: 'Wrong', before: 'a', after: 'b' }), /not both/);
  await assert.rejects(call('add', { ...base, requestId: 'metadata', label: 'Wrong [waiting] now' }), /metadata or a waiting marker/);
  await call('close', { run });
});

test('default MCP interface validates arguments and exposes the compact coordinator API', async (t) => {
  const file = await fixture(t, '## Todo\n## Done\n');
  const server = fileURLToPath(new URL('./mcp-server.mjs', import.meta.url));
  const child = spawn(process.execPath, [server], { stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function send(method, params = {}) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n');
    const line = await lines.next();
    assert.equal(line.done, false);
    return JSON.parse(line.value).result;
  }
  async function call(name, args) {
    const response = await send('tools/call', { name, arguments: args });
    return response.isError ? response.content[0].text : JSON.parse(response.content[0].text);
  }
  const initialized = await send('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(initialized.protocolVersion, '2024-11-05');
  assert.deepEqual(await send('ping'), {});
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'unknown' }) + '\n');
  const unknown = JSON.parse((await lines.next()).value);
  assert.equal(unknown.error.code, -32601);
  const names = (await send('tools/list')).tools.map(item => item.name);
  assert.ok(names.includes('tree_open'));
  assert.ok(!names.includes('queue_claim'));
  const generated = await call('tree_ids', { count: 3 });
  assert.equal(new Set(generated.ids).size, 3);
  assert.match(await call('tree_ids', { count: 101 }), /Invalid argument/);
  assert.match(await call('tree_open', { file }), /Missing required argument/);
  const { run } = await call('tree_open', { file, requestId: 'mcp-session' });
  assert.match(await call('tree_add', { file, run, requestId: 'bad', parentId: null, label: 'Test', unknown: true }), /Unknown argument/);
  const added = await call('tree_add', { file, run, requestId: 'add', parentId: null, label: 'Test' });
  assert.match(added.id, /^task-/);
  assert.deepEqual(added.ready.map(task => task.id), [added.id]);
  const snapshot = await call('tree_read', { file, run });
  assert.equal(snapshot.revision, added.revision);
  assert.equal(snapshot.tree.tasks[0].id, added.id);
  assert.match(await call('tree_checkpoint', { file, run, requestId: 'empty', id: added.id }), /Invalid checkpoint/);
  await call('tree_checkpoint', { file, run, requestId: 'checkpoint', id: added.id, nextAction: 'Continue' });
  await call('tree_wait', { file, run, requestId: 'wait', id: added.id, condition: 'Approval' });
  assert.match(await call('tree_complete', { file, run, requestId: 'early', id: added.id, result: 'Done' }), /waiting/);
  await call('tree_unblock', { file, run, requestId: 'unblock', id: added.id });
  await call('tree_complete', { file, run, requestId: 'complete', id: added.id, result: 'Checked' });
  const done = await call('tree_read', { file, run, section: 'Done' });
  assert.equal(done.tree.tasks[0].result, 'Checked');
  assert.equal(done.tree.tasks[0].checkpoint.nextAction, 'Continue');
  await call('tree_close', { file, run });
  child.stdin.end();
  await new Promise(resolve => child.once('exit', resolve));
});

test('waitFor supports multiple dependencies and tree_done reports completion', async (t) => {
  const file = await fixture(t, '## Todo\n\n## Done\n');
  const call = (name, args) => callAgentTool('tree_' + name, { file, ...args });
  const { run } = await call('open', { requestId: 'deps-session' });
  const a = await call('add', { run, requestId: 'deps-a', parentId: null, label: 'A' });
  const b = await call('add', { run, requestId: 'deps-b', parentId: null, label: 'B' });
  const c = await call('add', { run, requestId: 'deps-c', parentId: null, label: 'C', waitFor: [a.id, b.id] });
  assert.equal(c.ready.length, 1);
  await call('done', { run, requestId: 'deps-done-a', id: a.id, result: 'A complete' });
  let snapshot = await call('read', { run });
  assert.deepEqual(snapshot.ready.map(task => task.id), [b.id]);
  await call('done', { run, requestId: 'deps-done-b', id: b.id, result: 'B complete' });
  snapshot = await call('read', { run });
  assert.deepEqual(snapshot.ready.map(task => task.id), [c.id]);
  await call('done', { run, requestId: 'deps-done-c', id: c.id, result: 'C complete' });
  snapshot = await call('read', { run, section: 'Done' });
  assert.equal(snapshot.tree.tasks.at(-1).result, 'C complete');
});

test('coordinator operations serialize concurrent calls and replay concurrent retries once', async (t) => {
  const file = await fixture(t, '## Todo\n## Done\n');
  const call = (name, args) => callAgentTool('tree_' + name, { file, ...args });
  const { run } = await call('open', { requestId: 'concurrency' });
  const request = { run, requestId: 'same-request', parentId: null, label: 'Once' };
  const [first, retry, other] = await Promise.all([
    call('add', request),
    call('add', request),
    call('add', { ...request, requestId: 'other-request', label: 'Other' }),
  ]);
  assert.equal(first.id, retry.id);
  assert.equal(Number(first.replay) + Number(retry.replay), 1);
  const snapshot = await call('read', { run });
  assert.equal(snapshot.tree.tasks.length, 2);
  assert.deepEqual(new Set(snapshot.tree.tasks.map(task => task.id)), new Set([first.id, other.id]));
  await call('close', { run });
});

test('CLI uses the same coordinator interface across separate processes', async (t) => {
  const file = await fixture(t, '## Todo\n## Done\n');
  const cli = fileURLToPath(new URL('./queue-cli.mjs', import.meta.url));
  function call(command, args) {
    const result = spawnSync(process.execPath, [cli, command], { input: JSON.stringify({ file, ...args }), encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const { run } = call('open', { requestId: 'cli-session' });
  const added = call('add', { run, requestId: 'cli-add', parentId: null, label: 'CLI task' });
  assert.equal(call('read', { run }).tree.tasks[0].id, added.id);
  assert.equal(call('add', { run, requestId: 'cli-add', parentId: null, label: 'CLI task' }).replay, true);
  call('complete', { run, requestId: 'cli-complete', id: added.id, result: 'Checked' });
  call('close', { run });
});

test('separate processes cannot open the same tree for different coordinators', async (t) => {
  const file = await fixture(t, '## Todo\n## Done\n');
  const cli = fileURLToPath(new URL('./queue-cli.mjs', import.meta.url));
  function invoke(command, args) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [cli, command], { stdio: ['pipe', 'pipe', 'pipe'] });
      let output = '';
      let error = '';
      child.stdout.on('data', data => { output += data; });
      child.stderr.on('data', data => { error += data; });
      child.on('error', reject);
      child.on('close', status => resolve({ status, output, error }));
      child.stdin.end(JSON.stringify({ file, ...args }));
    });
  }
  const opened = await Promise.all(['one', 'two'].map(requestId => invoke('open', { requestId })));
  assert.equal(opened.filter(result => result.status === 0).length, 1);
  const run = JSON.parse(opened.find(result => result.status === 0).output).run;
  assert.match(opened.find(result => result.status !== 0).error, /claimed/);
  const writes = await Promise.all(['a', 'b', 'c'].map(requestId =>
    invoke('add', { run, requestId, parentId: null, label: requestId })));
  assert.ok(writes.every(result => result.status === 0), JSON.stringify(writes));
  const snapshot = await callAgentTool('tree_read', { file, run });
  assert.equal(snapshot.tree.tasks.length, 3);
  await callAgentTool('tree_close', { file, run });
});

test('create does not overwrite existing files and supports retrying a lost response', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'task-create-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'new.md');
  const request = { file, requestId: 'create-session' };
  const created = await callAgentTool('tree_create', request);
  assert.deepEqual(created.tree.tasks, []);
  const replay = await callAgentTool('tree_create', request);
  assert.equal(replay.run, created.run);
  assert.equal(replay.replay, true);
  await assert.rejects(callAgentTool('tree_create', { file, requestId: 'different' }), /already exists/);
  await callAgentTool('tree_close', { file, run: created.run });
  await assert.rejects(callAgentTool('tree_create', request), /already closed/);
});

test('a committed coordinator add is replayed after its writer crashes', { timeout: 10000 }, async (t) => {
  const file = await fixture(t, '## Todo\n## Done\n');
  const { run } = await callAgentTool('tree_open', { file, requestId: 'crash-session' });
  const api = new URL('./agent-api.mjs', import.meta.url).href;
  const request = { file, run, requestId: 'crashed-add', parentId: null, label: 'Once' };
  const script = `
    import fs from 'node:fs/promises';
    import { syncBuiltinESMExports } from 'node:module';
    const rename = fs.rename;
    fs.rename = async (from, to) => {
      const result = await rename(from, to);
      if (to === process.argv[1]) {
        process.stdout.write('committed\\n');
        process.stdin.resume();
        await new Promise(() => {});
      }
      return result;
    };
    syncBuiltinESMExports();
    const { callAgentTool } = await import(${JSON.stringify(api)});
    await callAgentTool('tree_add', JSON.parse(process.argv[2]));
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, file, JSON.stringify(request)], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  const [signal] = await once(child.stdout, 'data');
  assert.equal(signal.toString(), 'committed\n');
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  await callAgentTool('tree_recover', { file, confirmedInactive: true });
  const retry = await callAgentTool('tree_add', request);
  assert.equal(retry.replay, true);
  const read = await callAgentTool('tree_read', { file, run });
  assert.deepEqual(read.tree.tasks.map(task => task.id), [retry.id]);
  await callAgentTool('tree_close', { file, run });
});

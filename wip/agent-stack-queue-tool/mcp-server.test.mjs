import { deepStrictEqual, equal, match, ok } from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('MCP server lists and calls queue operations', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'queue-mcp-'));
  const file = join(directory, 'tree.md');
  await writeFile(file, '# Example\n\n## Todo\n\n1. One <!-- id:one -->\n\n## Done\n', 'utf8');
  const server = fileURLToPath(new URL('./mcp-server.mjs', import.meta.url));
  const child = spawn(process.execPath, [server], { stdio: ['pipe', 'pipe', 'inherit'] });
  const responses = [];
  child.stdout.setEncoding('utf8');
  let buffer = '';
  child.stdout.on('data', chunk => {
    buffer += chunk;
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
      responses.push(JSON.parse(buffer.slice(0, newline)));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  });

  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
  await waitForResponses(responses, 1);
  equal(responses[0].result.serverInfo.name, 'agent-stack-queue');

  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
  await waitForResponses(responses, 2);
  match(responses[1].result.tools.map(tool => tool.name).join(','), /queue_claim/);

  child.stdin.write(JSON.stringify({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'queue_claim', arguments: { file, run: 'run-a' } },
  }) + '\n');
  await waitForResponses(responses, 3);
  equal(responses[2].result.isError, false);

  child.stdin.end();
  await new Promise(resolve => child.once('exit', resolve));
  await rm(directory, { recursive: true, force: true });
});

async function waitForResponses(responses, count) {
  for (let attempt = 0; attempt < 100 && responses.length < count; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  equal(responses.length, count);
}

test('every MCP queue operation persists its output and reports errors', { timeout: 10000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'queue-mcp-lifecycle-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'tree.md');
  await writeFile(file, '## Todo\n1. Parent <!-- id:parent -->\n## Done\n');
  const server = fileURLToPath(new URL('./mcp-server.mjs', import.meta.url));
  const child = spawn(process.execPath, [server], { stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function send(method, params = {}) {
    const requestId = ++id;
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: requestId, method, params }) + '\n');
    const line = await lines.next();
    equal(line.done, false);
    const response = JSON.parse(line.value);
    equal(response.id, requestId);
    return response.result;
  }
  async function call(name, args, isError = false) {
    const result = await send('tools/call', { name, arguments: args });
    equal(result.isError, isError, JSON.stringify(result));
    return isError ? result.content[0].text : JSON.parse(result.content[0].text);
  }
  await send('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  const names = (await send('tools/list')).tools.map(tool => tool.name).sort();
  deepStrictEqual(names, ['queue_add', 'queue_checkpoint', 'queue_claim', 'queue_read', 'queue_ready', 'queue_recover', 'queue_release', 'queue_retire', 'queue_unblock', 'queue_wait']);
  await call('queue_claim', { file, run: 'agent' });
  equal((await call('queue_read', { file })).tasks[0].id, 'parent');
  equal((await call('queue_ready', { file })).tasks[0].id, 'parent');
  let revision = 0;
  async function change(name, args) {
    const result = await call('queue_' + name, { file, run: 'agent', revision, operationId: name, ...args });
    revision = result.revision;
  }
  await change('add', { anchor: 'parent', level: 'child', position: 'tail', task: { id: 'child', label: 'Child' } });
  const checkpointRevision = revision;
  await change('checkpoint', { id: 'child', nextAction: 'Resume work', contextLinks: ['[context](context.md)'] });
  const replay = await call('queue_checkpoint', {
    file, run: 'agent', revision: checkpointRevision, operationId: 'checkpoint',
    id: 'child', nextAction: 'Resume work', contextLinks: ['[context](context.md)'],
  });
  equal(replay.replay, true);
  await change('wait', { id: 'child', condition: 'Approval' });
  equal((await call('queue_ready', { file })).tasks.length, 0);
  await change('unblock', { id: 'child' });
  await change('retire', { id: 'child', result: '[result](result.md)' });
  const done = await call('queue_read', { file, section: 'Done' });
  equal(done.tasks[0].children.tasks[0].result, '[result](result.md)');
  equal(done.tasks[0].children.tasks[0].checkpoint.nextAction, 'Resume work');
  match(await call('queue_wait', { file, run: 'wrong', revision, operationId: 'error', id: 'parent', condition: 'x' }, true), /not claimed/);
  match(await call('queue_recover', { file, confirmedInactive: false }, true), /confirmation/);
  await call('queue_release', { file, run: 'agent' });
  child.stdin.end();
  await new Promise(resolve => child.once('exit', resolve));
});

test('MCP schemas expose checkpoint and retirement data needed by clients', { timeout: 10000 }, async (t) => {
  const server = fileURLToPath(new URL('./mcp-server.mjs', import.meta.url));
  const child = spawn(process.execPath, [server], { stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n');
  const response = JSON.parse((await lines.next()).value);
  const checkpoint = response.result.tools.find(tool => tool.name === 'queue_checkpoint');
  const retire = response.result.tools.find(tool => tool.name === 'queue_retire');
  ok(checkpoint.inputSchema.properties.nextAction);
  ok(checkpoint.inputSchema.properties.contextLinks);
  ok(retire.inputSchema.properties.result);
  ok(retire.inputSchema.required.includes('result'));
  child.stdin.end();
  await new Promise(resolve => child.once('exit', resolve));
});

import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { callAgentTool } from './agent-api.mjs';

test('trees are addressed by name under TASK_TREES_DIR', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trees-'));
  process.env.TASK_TREES_DIR = root;
  const created = await callAgentTool('tree_create', { tree: 'release-2026', requestId: 'n1' });
  const added = await callAgentTool('tree_add', { tree: 'release-2026', run: created.run, requestId: 'n2', parentId: null, label: 'Ship' });
  assert.equal(added.ready.length, 1);
  assert.match(await readFile(join(root, 'release-2026.md'), 'utf8'), /Ship/);
  await callAgentTool('tree_close', { tree: 'release-2026', run: created.run });
});

test('tree and file are mutually exclusive and names are validated', async () => {
  await assert.rejects(callAgentTool('tree_open', { tree: 'a', file: '/x.md', requestId: 'n3' }), /exactly one/);
  await assert.rejects(callAgentTool('tree_open', { requestId: 'n4' }), /exactly one/);
  for (const bad of ['../evil', 'A', 'a/b', '.hidden', 'x..y']) {
    await assert.rejects(callAgentTool('tree_open', { tree: bad, requestId: 'n5' }), /Invalid tree name/, bad);
  }
});

test('tree_list reports name, description, claim state and ready count', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trees-'));
  process.env.TASK_TREES_DIR = root;
  assert.deepEqual(await callAgentTool('tree_list', {}), { trees: [] });
  const created = await callAgentTool('tree_create', { tree: 'alpha', requestId: 'l1' });
  await callAgentTool('tree_add', { tree: 'alpha', run: created.run, requestId: 'l2', parentId: null, label: 'One' });
  await writeFile(join(root, 'beta.md'), '<!-- tree-description: Second tree -->\n\n## Todo\n\n## Done\n');
  const { trees } = await callAgentTool('tree_list', {});
  assert.deepEqual(trees.map(({ name, description, claimed, readyCount, blockedCount, doneCount }) => ({ name, description, claimed, readyCount, blockedCount, doneCount })), [
    { name: 'alpha', description: '', claimed: true, readyCount: 1, blockedCount: 0, doneCount: 0 },
    { name: 'beta', description: 'Second tree', claimed: false, readyCount: 0, blockedCount: 0, doneCount: 0 },
  ]);
});

test('tree_create stores description/instructions and tree_index writes metadata docs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trees-'));
  process.env.TASK_TREES_DIR = root;
  const created = await callAgentTool('tree_create', { tree: 'docs-tree', requestId: 'i1', description: 'Docs work', instructions: 'Use these instructions.\nReport verified results.' });
  await callAgentTool('tree_close', { tree: 'docs-tree', run: created.run });
  await assert.rejects(callAgentTool('tree_create', { tree: 'bad', requestId: 'i2', description: 'x --> y' }), /description/);
  const written = await callAgentTool('tree_index', {});
  const index = await readFile(written.index, 'utf8');
  assert.match(index, /\| \[docs-tree\]\(docs\/docs-tree\.md\) \| Docs work \|/);
  assert.match(index, /Use these instructions\. Report verified results\./);
  const doc = await readFile(join(root, 'docs', 'docs-tree.md'), 'utf8');
  assert.match(doc, /tree: "docs-tree"/);
  assert.match(doc, /Use these instructions\.\nReport verified results\./);
});

test('trees can be described, instructed, and retired without deleting history', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trees-'));
  process.env.TASK_TREES_DIR = root;
  const created = await callAgentTool('tree_create', { tree: 'managed', requestId: 'm1' });
  await callAgentTool('tree_describe', { tree: 'managed', run: created.run, requestId: 'm2', description: 'Managed tree' });
  await callAgentTool('tree_instruct', { tree: 'managed', run: created.run, requestId: 'm3', instructions: 'Inspect the evidence before reporting Done.' });
  await callAgentTool('tree_retire', { tree: 'managed', run: created.run, requestId: 'm4' });
  const [managed] = (await callAgentTool('tree_list', {})).trees;
  assert.equal(managed.description, 'Managed tree');
  assert.equal(managed.instructions, 'Inspect the evidence before reporting Done.');
  assert.equal(managed.retired, true);
  const text = await readFile(join(root, 'managed.md'), 'utf8');
  assert.match(text, /## Todo/);
  assert.match(text, /task-tree-retired:/);
  await callAgentTool('tree_close', { tree: 'managed', run: created.run });
});

test('MCP server exposes the index and trees as resources', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trees-'));
  await writeFile(join(root, 'gamma.md'), '<!-- tree-description: Third -->\n\n## Todo\n\n## Done\n');
  const lines = ['resources/list', 'resources/read'].map((method, id) =>
    JSON.stringify({ jsonrpc: '2.0', id: id + 1, method, params: method === 'resources/read' ? { uri: 'trees://gamma' } : {} }));
  const out = spawnSync(process.execPath, [new URL('./mcp-server.mjs', import.meta.url).pathname], {
    input: lines.join('\n') + '\n', encoding: 'utf8', env: { ...process.env, TASK_TREES_DIR: root }, timeout: 3000,
  }).stdout.trim().split('\n').map(JSON.parse);
  assert.deepEqual(out[0].result.resources.map(r => r.uri).sort(), ['trees://gamma', 'trees://index']);
  assert.match(out[1].result.contents[0].text, /Third/);
});

test('cross-tree waitFor reports missing and Done progress', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trees-'));
  process.env.TASK_TREES_DIR = root;
  const target = await callAgentTool('tree_create', { tree: 'target', requestId: 'cross-target-open' });
  const targetTask = await callAgentTool('tree_add', { tree: 'target', run: target.run, requestId: 'cross-target-task', parentId: null, label: 'Target result' });
  await callAgentTool('tree_done', { tree: 'target', run: target.run, requestId: 'cross-target-done', id: targetTask.id, result: 'Target complete' });
  await callAgentTool('tree_close', { tree: 'target', run: target.run });

  const source = await callAgentTool('tree_create', { tree: 'source', requestId: 'cross-source-open' });
  const sourceTask = await callAgentTool('tree_add', {
    tree: 'source',
    run: source.run,
    requestId: 'cross-source-task',
    parentId: null,
    label: 'Wait for target',
    waitFor: [`tree:target#${targetTask.id}`, 'tree:missing#task-missing'],
  });
  const sourceSnapshot = await callAgentTool('tree_read', { tree: 'source', run: source.run });
  assert.deepEqual(sourceSnapshot.ready, []);
  const blocked = await callAgentTool('tree_read', { tree: 'source', run: source.run, section: 'Blocked' });
  assert.equal(blocked.tree.blocked[0].dependencyStatus[`tree:target#${targetTask.id}`], 'done');
  assert.equal(blocked.tree.blocked[0].dependencyStatus['tree:missing#task-missing'], 'missing');
  await callAgentTool('tree_close', { tree: 'source', run: source.run });
});

test('each tree has Todo, Done and Blocked views', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trees-'));
  process.env.TASK_TREES_DIR = root;
  const created = await callAgentTool('tree_create', { tree: 'views', requestId: 'v1' });
  const a = await callAgentTool('tree_add', { tree: 'views', run: created.run, requestId: 'v2', parentId: null, label: 'Waits' });
  await callAgentTool('tree_wait', { tree: 'views', run: created.run, requestId: 'v3', id: a.id, condition: 'CI green' });
  const view = await callAgentTool('tree_read', { tree: 'views', run: created.run, section: 'Blocked' });
  assert.deepEqual(view.tree.blocked.map(({ id, waiting }) => ({ id, waiting })), [{ id: a.id, waiting: 'CI green' }]);
  assert.equal((await callAgentTool('tree_list', {})).trees[0].blockedCount, 1);
  await callAgentTool('tree_close', { tree: 'views', run: created.run });
});

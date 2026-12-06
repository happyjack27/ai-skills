import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatchPayloads, dispatchEnabled, getLauncher, inspectAllReady, planAllDispatch, planDispatch, shouldDispatch, watchDispatch } from './dispatch.mjs';
import { callAgentTool } from './agent-api.mjs';

test('dry-run plans only ready tasks and names every launcher payload', () => {
  const ready = [{ id: 'task-a', action: 'run', path: ['task-a'] }];
  const plan = planDispatch('release-2026', ready);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].launcher, 'dry-run');
  assert.equal(plan[0].payload['local-cli'].command, 'copilot');
  assert.equal(plan[0].payload['github-issue'].command, 'gh');
  assert.equal(plan[0].payload.actions.command, 'gh');
  assert.equal(plan[0].taskId, 'task-a');
});

test('dispatch payloads identify the exact tree and task', () => {
  const payloads = dispatchPayloads('release-2026', { id: 'task-a' });
  assert.match(payloads['local-cli'].args[1], /release-2026/);
  assert.match(payloads['local-cli'].args[1], /task-a/);
  assert.match(payloads['github-issue'].args.join(' '), /@copilot/);
  assert.deepEqual(JSON.parse(payloads.actions.input), { tree: 'release-2026', taskId: 'task-a' });
});

test('launcher registry resolves local, issue and actions implementations', () => {
  for (const name of ['local-cli', 'github-issue', 'actions']) {
    const payload = getLauncher(name)({ treeName: 'release-2026', task: { id: 'task-a' } });
    assert.equal(payload.command, name === 'actions' || name === 'github-issue' ? 'gh' : 'copilot');
  }
  assert.throws(() => getLauncher('unknown'), /Unknown launcher/);
});

test('dispatch intent deduplicates recent launches and retries abandoned or failed launches', () => {
  const now = Date.parse('2026-12-05T20:00:00Z');
  assert.equal(shouldDispatch(null, now), true);
  assert.equal(shouldDispatch({ status: 'launching', launchedAt: '2026-12-05T19:50:00Z' }, now, 30 * 60 * 1000), false);
  assert.equal(shouldDispatch({ status: 'launching', launchedAt: '2026-12-05T19:29:00Z' }, now, 30 * 60 * 1000), true);
  assert.equal(shouldDispatch({ status: 'failed', launchedAt: '2026-12-05T19:59:00Z' }, now), true);
});

test('planning excludes verify candidates and applies the concurrency cap', () => {
  const ready = [
    { id: 'task-a', action: 'run' },
    { id: 'task-b', action: 'verify' },
    { id: 'task-c', action: 'run' },
  ];
  assert.deepEqual(planDispatch('tree', ready, 'dry-run', { concurrency: 1 }).map(p => p.taskId), ['task-a']);
  assert.deepEqual(planDispatch('tree', ready, 'dry-run', { concurrency: 2 }).map(p => p.taskId), ['task-a', 'task-c']);
});

test('execution requires an explicit per-tree dispatch marker', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dispatch-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'tree.md');
  await writeFile(file, '## Todo\n## Done\n');
  assert.equal(await dispatchEnabled({ file }), false);
  await writeFile(file, '<!-- task-tree-dispatch:true -->\n## Todo\n## Done\n');
  assert.equal(await dispatchEnabled({ file }), true);
});

test('supervised watch returns bounded dry-run ticks', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dispatch-watch-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'tree.md');
  await writeFile(file, '<!-- task-tree-dispatch:true -->\n## Todo\n1. Ready work <!-- id:ready -->\n## Done\n');
  const ticks = await watchDispatch({ file }, { maxTicks: 2, intervalMs: 0, execute: false });
  assert.equal(ticks.length, 2);
  assert.deepEqual(ticks[0].ready, ['ready']);
  assert.deepEqual(ticks[1].ready, ['ready']);
});

test('central scheduler aggregates Ready tasks across named trees', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'multi-tree-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.TASK_TREES_DIR = root;
  const a = await callAgentTool('tree_create', { tree: 'alpha', requestId: 'multi-a-create' });
  await callAgentTool('tree_add', { tree: 'alpha', run: a.run, requestId: 'multi-a-task', parentId: null, label: 'Alpha work' });
  await callAgentTool('tree_close', { tree: 'alpha', run: a.run });
  const b = await callAgentTool('tree_create', { tree: 'beta', requestId: 'multi-b-create' });
  await callAgentTool('tree_add', { tree: 'beta', run: b.run, requestId: 'multi-b-task', parentId: null, label: 'Beta work' });
  await callAgentTool('tree_close', { tree: 'beta', run: b.run });
  const ready = await inspectAllReady();
  assert.deepEqual(ready.map(record => record.tree).sort(), ['alpha', 'beta']);
  const plans = planAllDispatch(ready, 'dry-run', 1);
  assert.equal(plans.length, 1);
  assert.equal(plans[0].tree, 'alpha');
});

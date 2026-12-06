import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { treeFile } from './tree-names.mjs';
import { callAgentTool } from './agent-api.mjs';

export function dispatchPayloads(treeName, task) {
  const prompt = `Use the task tree "${treeName}". Open and claim it, work task ${task.id}, checkpoint progress, report the verified result with tree_done, and close the tree.`;
  return {
    'local-cli': { command: 'copilot', args: ['-p', prompt] },
    'github-issue': {
      command: 'gh',
      args: ['issue', 'create', '--title', `Task ${task.id}`, '--body', prompt, '--assignee', '@copilot'],
    },
    'actions': {
      command: 'gh',
      args: ['workflow', 'run', 'agent-task.yml', '--ref', 'main', '--json'],
      input: JSON.stringify({ tree: treeName, taskId: task.id }),
    },
  };
}

export const launcherRegistry = Object.freeze({
  'local-cli': ({ treeName, task }) => dispatchPayloads(treeName, task)['local-cli'],
  'github-issue': ({ treeName, task }) => dispatchPayloads(treeName, task)['github-issue'],
  'actions': ({ treeName, task }) => dispatchPayloads(treeName, task).actions,
});

export function getLauncher(name) {
  const launcher = launcherRegistry[name];
  if (!launcher) throw new Error(`Unknown launcher: ${name}`);
  return launcher;
}

export function planDispatch(treeName, ready, launcher = 'dry-run', options = {}) {
  const cap = options.concurrency === undefined ? 1 : options.concurrency;
  if (!Number.isSafeInteger(cap) || cap < 1) throw new Error('concurrency must be a positive integer');
  return ready.filter(task => task.action === 'run').slice(0, cap).map(task => ({
    tree: treeName,
    taskId: task.id,
    path: task.path,
    action: task.action,
    launcher,
    payload: launcher === 'dry-run'
      ? dispatchPayloads(treeName, task)
      : getLauncher(launcher)({ treeName, task }),
  }));
}

export async function dispatchEnabled(address) {
  const file = address.file ?? treeFile(address.tree);
  const text = await readFile(file, 'utf8');
  return /<!--\s*task-tree-dispatch:\s*true\s*-->/.test(text);
}

export async function inspectReady(address, requestId) {
  const opened = await callAgentTool('tree_open', { ...address, requestId });
  try {
    return opened.ready;
  } finally {
    await callAgentTool('tree_close', { ...address, run: opened.run });
  }
}

export function executeDispatch(plan, spawn = spawnSync) {
  if (!plan.payload) throw new Error('A launcher payload is required');
  const result = spawn(plan.payload.command, plan.payload.args, {
    input: plan.payload.input,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`${plan.payload.command} dispatch failed: ${result.stderr || result.error?.message || 'unknown error'}`);
  }
  return result.stdout.trim();
}

export const DEFAULT_DISPATCH_TTL_MS = 30 * 60 * 1000;

export function shouldDispatch(record, now = Date.now(), ttlMs = DEFAULT_DISPATCH_TTL_MS) {
  if (!record) return true;
  if (record.status === 'failed') return true;
  if (record.status !== 'launching' && record.status !== 'dispatched') return true;
  const launchedAt = Date.parse(record.launchedAt);
  return !Number.isFinite(launchedAt) || now - launchedAt >= ttlMs;
}

function findTask(list, id) {
  for (const task of list.tasks) {
    if (task.id === id) return task;
    if (task.children) {
      const found = findTask(task.children, id);
      if (found) return found;
    }
  }
}

function readDispatchRecord(todo, taskId) {
  const task = findTask(todo, taskId);
  if (!task?.checkpoint?.externalAction) return null;
  try {
    const record = JSON.parse(task.checkpoint.externalAction);
    return record?.kind === 'agent-task-dispatch' ? record : null;
  } catch {
    return null;
  }
}

export async function executeDispatchOnce(address, plan, now = Date.now(), spawn = spawnSync) {
  const opened = await callAgentTool('tree_open', { ...address, requestId: 'dispatch-open-' + randomUUID() });
  try {
    const snapshot = await callAgentTool('tree_read', { ...address, run: opened.run });
    const record = readDispatchRecord(snapshot.tree, plan.taskId);
    if (!shouldDispatch(record, now)) {
      return { taskId: plan.taskId, skipped: true, record };
    }
    const launchedAt = new Date(now).toISOString();
    await callAgentTool('tree_checkpoint', {
      ...address,
      run: opened.run,
      requestId: 'dispatch-launch-' + plan.taskId,
      id: plan.taskId,
      externalAction: JSON.stringify({
        kind: 'agent-task-dispatch',
        status: 'launching',
        launcher: plan.launcher,
        launchedAt,
      }),
    });
    try {
      const output = executeDispatch(plan, spawn);
      await callAgentTool('tree_checkpoint', {
        ...address,
        run: opened.run,
        requestId: 'dispatch-result-' + plan.taskId,
        id: plan.taskId,
        externalAction: JSON.stringify({
          kind: 'agent-task-dispatch',
          status: 'dispatched',
          launcher: plan.launcher,
          launchedAt,
          output,
        }),
      });
      return { taskId: plan.taskId, skipped: false, output };
    } catch (error) {
      await callAgentTool('tree_checkpoint', {
        ...address,
        run: opened.run,
        requestId: 'dispatch-failed-' + plan.taskId,
        id: plan.taskId,
        externalAction: JSON.stringify({
          kind: 'agent-task-dispatch',
          status: 'failed',
          launcher: plan.launcher,
          launchedAt,
          error: error.message,
        }),
      });
      throw error;
    }
  } finally {
    await callAgentTool('tree_close', { ...address, run: opened.run });
  }
}

export async function watchDispatch(address, options = {}) {
  if (!(await dispatchEnabled(address))) {
    throw new Error('Dispatch is not enabled for this tree; add <!-- task-tree-dispatch:true -->');
  }
  const intervalMs = options.intervalMs ?? 1000;
  const maxTicks = options.maxTicks ?? Infinity;
  const launcher = options.launcher ?? 'dry-run';
  const concurrency = options.concurrency ?? 1;
  const name = address.tree ?? address.file;
  const ticks = [];
  for (let tick = 1; tick <= maxTicks; tick += 1) {
    const ready = await inspectReady(address, 'dispatch-watch-' + randomUUID());
    const plans = planDispatch(name, ready, launcher, { concurrency });
    const results = [];
    if (options.execute) {
      for (const plan of plans) {
        results.push(await executeDispatchOnce(address, plan));
      }
    }
    ticks.push({ tick, ready: ready.map(task => task.id), plans, results });
    if (options.onTick) options.onTick(ticks.at(-1));
    if (tick < maxTicks && intervalMs > 0) {
      await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
  }
  return ticks;
}

export async function inspectAllReady(options = {}) {
  const { trees } = await callAgentTool('tree_list', {});
  const scheduled = [];
  for (const tree of trees) {
    if (tree.retired) continue;
    if (options.dispatchOptInOnly && !(await dispatchEnabled({ tree: tree.name }))) continue;
    if (tree.claimed) continue;
    const requestId = 'dispatch-all-open-' + randomUUID();
    let opened;
    try {
      opened = await callAgentTool('tree_open', { tree: tree.name, requestId });
    } catch {
      continue;
    }
    try {
      scheduled.push(...opened.ready.map(task => ({
        tree: tree.name,
        taskId: task.id,
        action: task.action,
        path: task.path,
      })));
    } finally {
      await callAgentTool('tree_close', { tree: tree.name, run: opened.run });
    }
  }
  return scheduled;
}

export function planAllDispatch(records, launcher = 'dry-run', concurrency = 1) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error('concurrency must be a positive integer');
  }
  const plans = [];
  for (const record of records) {
    if (plans.length >= concurrency) break;
    if (record.action !== 'run') continue;
    plans.push({
      tree: record.tree,
      taskId: record.taskId,
      path: record.path,
      action: record.action,
      launcher,
      payload: launcher === 'dry-run'
        ? dispatchPayloads(record.tree, { id: record.taskId })
        : getLauncher(launcher)({ treeName: record.tree, task: { id: record.taskId } }),
    });
  }
  return plans;
}

export async function watchAllDispatch(options = {}) {
  const maxTicks = options.maxTicks ?? Infinity;
  const intervalMs = options.intervalMs ?? 1000;
  const concurrency = options.concurrency ?? 1;
  const launcher = options.launcher ?? 'dry-run';
  const ticks = [];
  for (let tick = 1; tick <= maxTicks; tick += 1) {
    const ready = await inspectAllReady({ dispatchOptInOnly: options.dispatchOptInOnly });
    const plans = planAllDispatch(ready, launcher, concurrency);
    const results = [];
    if (options.execute) {
      for (const plan of plans) {
        results.push(await executeDispatchOnce({ tree: plan.tree }, plan));
      }
    }
    ticks.push({ tick, ready, plans, results });
    if (options.onTick) options.onTick(ticks.at(-1));
    if (tick < maxTicks && intervalMs > 0) {
      await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
  }
  return ticks;
}

import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { add, checkpoint, retire, unblock, wait } from './queue.mjs';
import { ready } from './readiness.mjs';
import { closeCoordinator, mutateCurrent, openCoordinator, readSnapshot, recoverTree } from './queue-store.mjs';
import { validateInput } from './tool-schema.mjs';

function findTask(list, id) {
  for (const task of list.tasks) {
    if (task.id === id) return task;
    if (task.children) {
      const found = findTask(task.children, id);
      if (found) return found;
    }
  }
}

function addTask(document, request, id) {
  const { parentId, label, before, after, childrenMode, independentOf } = request;
  if (parentId !== null && (typeof parentId !== 'string' || !parentId)) {
    throw new Error('parentId must be a task ID or null for the root');
  }
  if (before !== undefined && after !== undefined) throw new Error('Specify before or after, not both');
  if (childrenMode !== undefined && !['serial', 'parallel'].includes(childrenMode)) {
    throw new Error('childrenMode must be serial or parallel');
  }
  if (typeof label !== 'string' || /<!--\s*(?:id|independent-of|children|checkpoint|result)\s*:|\s+\[waiting\](?:\s|$)/.test(label)) {
    throw new Error('Label must not contain task metadata or a waiting marker');
  }
  if (findTask(document.todo, id) || findTask(document.done, id)) {
    throw new Error('Generated task ID already exists');
  }
  let list = document.todo;
  if (parentId !== null) {
    const parent = findTask(document.todo, parentId);
    if (!parent) throw new Error('Unknown parent task: ' + parentId);
    if (parent.children && childrenMode && parent.children.mode !== childrenMode) {
      throw new Error('Existing children use a different mode');
    }
    parent.children ??= { mode: childrenMode ?? 'serial', tasks: [] };
    list = parent.children;
  } else if (childrenMode && childrenMode !== 'serial') {
    throw new Error('The root list must be serial');
  }
  if (list.mode === 'parallel' && (before !== undefined || after !== undefined)) {
    throw new Error('Parallel lists only support appending');
  }

  let anchor = parentId;
  let level = parentId === null ? 'sibling' : 'child';
  let position = 'tail';
  let insertionIndex = list.tasks.length;
  if (before !== undefined || after !== undefined) {
    const reference = before ?? after;
    if (typeof reference !== 'string' || !reference) throw new Error('Placement must name a sibling task');
    const index = list.tasks.findIndex(task => task.id === reference);
    if (index < 0) throw new Error('Placement task is not a child of the specified parent');
    insertionIndex = before !== undefined ? index : index + 1;
    if (before !== undefined && index === 0) {
      position = 'head';
    } else {
      anchor = before !== undefined ? list.tasks[index - 1].id : reference;
      level = 'sibling';
      position = 'next';
    }
  }
  if (independentOf !== undefined) {
    if (list.mode !== 'serial' || !Array.isArray(independentOf)
        || new Set(independentOf).size !== independentOf.length
        || !independentOf.every(reference => list.tasks.slice(0, insertionIndex).some(task => task.id === reference))) {
      throw new Error('independentOf must name distinct preceding siblings in a serial list');
    }
  }
  document.todo = add(document.todo, {
    anchor, level, position, task: { id, label, independentOf },
  });
}

function snapshot(document, revision, section = 'Todo') {
  if (!['Todo', 'Done'].includes(section)) throw new Error('section must be Todo or Done');
  return {
    revision,
    tree: section === 'Todo' ? document.todo : document.done,
    ready: ready(document.todo),
  };
}

export async function callAgentTool(name, args) {
  validateInput(name, args);
  if (name === 'tree_ids') return { ids: Array.from({ length: args.count ?? 1 }, () => randomUUID()) };
  if (name === 'tree_create' || name === 'tree_open') {
    if (name === 'tree_create') {
      const marker = '<!-- task-tree-created:' + createHash('sha256').update(args.requestId).digest('hex') + ' -->';
      try {
        await writeFile(args.file, marker + '\n\n## Todo\n\n## Done\n', { flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (!(await readFile(args.file, 'utf8')).startsWith(marker + '\n')) {
          throw new Error('Tree file already exists; use tree_open to open it');
        }
      }
    }
    const opened = await openCoordinator(args.file, args.requestId);
    return { run: opened.run, ...snapshot(opened.document, opened.revision), replay: opened.replay };
  }
  if (name === 'tree_read') {
    if (!args.run) throw new Error('A coordinator run is required');
    const read = await readSnapshot(args.file, args.run);
    return snapshot(read.document, read.revision, args.section);
  }
  if (name === 'tree_close') return closeCoordinator(args.file, args.run);
  if (name === 'tree_recover') return recoverTree(args.file, args.confirmedInactive);
  if (!['tree_add', 'tree_checkpoint', 'tree_wait', 'tree_unblock', 'tree_complete'].includes(name)) {
    throw new Error('Unknown tool: ' + name);
  }
  const { file, run, requestId, ...request } = args;
  if (typeof requestId !== 'string' || !requestId.trim()) throw new Error('A unique request ID is required');
  const id = 'task-' + createHash('sha256').update(run + '\0' + requestId).digest('hex').slice(0, 32);
  const result = await mutateCurrent(file, run, 'request:' + requestId, document => {
    if (name === 'tree_add') addTask(document, request, id);
    if (name === 'tree_checkpoint') document.todo = checkpoint(document.todo, request);
    if (name === 'tree_wait') document.todo = wait(document.todo, request);
    if (name === 'tree_unblock') document.todo = unblock(document.todo, request);
    if (name === 'tree_complete') {
      const updated = retire(document.todo, document.done, request);
      if (!ready(document.todo).some(candidate => candidate.id === request.id)) {
        throw new Error('Task is not ready to complete');
      }
      document.todo = updated.todo;
      document.done = updated.done;
    }
  }, { command: name, run, request });
  return {
    ...(name === 'tree_add' ? { id } : {}),
    revision: result.revision,
    replay: result.replay,
    ready: ready(result.document.todo),
  };
}

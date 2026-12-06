import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { listTrees, resolveTreeFile, treeFile, writeIndexFiles } from './tree-names.mjs';
import { parseMarkdown } from './markdown.mjs';
import { add, addWaitFor, checkpoint, clearWaitFor, removeWaitFor, retire, unblock, wait, waitFor } from './queue.mjs';
import { blocked, ready } from './readiness.mjs';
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

function collectWaitRefs(list, refs = new Set()) {
  for (const task of list.tasks) {
    for (const ref of task.waitFor ?? []) {
      if (ref.startsWith('tree:')) refs.add(ref);
    }
    if (task.children) collectWaitRefs(task.children, refs);
  }
  return refs;
}

async function resolveExternalDone(document) {
  const done = new Set();
  const missing = new Set();
  for (const ref of collectWaitRefs(document.todo)) {
    const match = /^tree:(.+)#(.+)$/.exec(ref);
    if (!match) continue;
    try {
      const text = await readFile(treeFile(match[1]), 'utf8');
      const target = parseMarkdown(text);
      if (findTask(target.done, match[2])) done.add(ref);
      else missing.add(ref);
    } catch {
      missing.add(ref);
    }
  }
  return { done, missing };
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
  if (request.waitFor !== undefined) {
    if (!Array.isArray(request.waitFor) || !request.waitFor.length
        || new Set(request.waitFor).size !== request.waitFor.length
        || !request.waitFor.every(reference => typeof reference === 'string'
          && (/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(reference)
            || /^tree:[a-z0-9][a-z0-9._-]{0,63}#[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(reference)))) {
      throw new Error('waitFor must contain distinct valid task IDs');
    }
  }
  document.todo = add(document.todo, {
    anchor, level, position,
    task: {
      id,
      label,
      independentOf,
      waitFor: request.waitFor,
      waitState: request.requiredState,
      waitUntil: request.timeoutAt ?? request.waitUntil,
      waitCondition: request.waitCondition,
    },
  });
  if (request.waitFor !== undefined) {
    document.todo = waitFor(document.todo, { id, waitFor: request.waitFor }, request.waitFor, document.done);
  }
}

async function snapshot(document, revision, section = 'Todo') {
  if (!['Todo', 'Done', 'Blocked'].includes(section)) throw new Error('section must be Todo, Done or Blocked');
  const externalState = await resolveExternalDone(document);
  const now = Date.now();
  return {
    revision,
    // Blocked is a view of waiting tasks still in Todo, listed with their conditions.
    tree: section === 'Todo' ? document.todo : section === 'Done' ? document.done : { blocked: blocked(document.todo, document.done, externalState.done, externalState.missing, [], now) },
    ready: ready(document.todo, document.done, externalState.done, now),
  };
}

function replacePreambleMarker(document, marker, line) {
  document.preamble = (document.preamble ?? []).filter(item => !item.includes(marker));
  if (line) document.preamble.push(line);
}

export async function callAgentTool(name, rawArgs) {
  validateInput(name, rawArgs);
  const args = resolveTreeFile(rawArgs);
  if (name === 'tree_list') return listTrees();
  if (name === 'tree_index') return writeIndexFiles();
  if (name === 'tree_ids') return { ids: Array.from({ length: args.count ?? 1 }, () => randomUUID()) };
  if (name === 'tree_create' || name === 'tree_open') {
    if (args.description !== undefined && (name !== 'tree_create' || /[\r\n]|-->/.test(args.description))) {
      throw new Error('description is only for tree_create and must be one line without "-->"');
    }
    if (args.instructions !== undefined && (name !== 'tree_create' || typeof args.instructions !== 'string' || !args.instructions.trim())) {
      throw new Error('instructions is only for tree_create and must be a nonempty string');
    }
    if (name === 'tree_create') {
      const marker = '<!-- task-tree-created:' + createHash('sha256').update(args.requestId).digest('hex') + ' -->';
      try {
        const description = args.description === undefined ? '' : '<!-- tree-description: ' + args.description + ' -->\n';
        const instructions = args.instructions === undefined ? '' : '<!-- tree-instructions:' +
          JSON.stringify(args.instructions).replace(/[<>&-]/g, char =>
            '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')) + ' -->\n';
        await writeFile(args.file, marker + '\n' + description + instructions + '\n## Todo\n\n## Done\n', { flag: 'wx' });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (!(await readFile(args.file, 'utf8')).startsWith(marker + '\n')) {
          throw new Error('Tree file already exists; use tree_open to open it');
        }
      }
    }
    const opened = await openCoordinator(args.file, args.requestId);
    return { run: opened.run, ...(await snapshot(opened.document, opened.revision)), replay: opened.replay };
  }
  if (name === 'tree_read') {
    if (!args.run) throw new Error('A coordinator run is required');
    const read = await readSnapshot(args.file, args.run);
    return await snapshot(read.document, read.revision, args.section);
  }
  if (name === 'tree_close') return closeCoordinator(args.file, args.run);
  if (name === 'tree_recover') return recoverTree(args.file, args.confirmedInactive);
  if (!['tree_add', 'tree_checkpoint', 'tree_wait', 'tree_wait_for', 'tree_wait_for_add', 'tree_wait_for_remove', 'tree_wait_for_clear', 'tree_unblock', 'tree_complete', 'tree_done',
      'tree_describe', 'tree_instruct', 'tree_retire'].includes(name)) {
    throw new Error('Unknown tool: ' + name);
  }
  const { file, run, requestId, ...request } = args;
  if (typeof requestId !== 'string' || !requestId.trim()) throw new Error('A unique request ID is required');
  const id = 'task-' + createHash('sha256').update(run + '\0' + requestId).digest('hex').slice(0, 32);
  const sourceText = await readFile(file, 'utf8');
  const sourceDocument = parseMarkdown(sourceText);
  const externalState = await resolveExternalDone(sourceDocument);
  const now = Date.now();
  const result = await mutateCurrent(file, run, 'request:' + requestId, document => {
    if (name === 'tree_add') addTask(document, request, id);
    if (name === 'tree_checkpoint') document.todo = checkpoint(document.todo, request);
    if (name === 'tree_wait') document.todo = wait(document.todo, request);
    if (name === 'tree_wait_for') document.todo = waitFor(document.todo, request, request.waitFor, document.done);
    if (name === 'tree_wait_for_add') document.todo = addWaitFor(document.todo, request, document.done);
    if (name === 'tree_wait_for_remove') document.todo = removeWaitFor(document.todo, request);
    if (name === 'tree_wait_for_clear') document.todo = clearWaitFor(document.todo, request);
    if (name === 'tree_unblock') document.todo = unblock(document.todo, request);
    if (name === 'tree_describe') {
      if (typeof request.description !== 'string' || /[\r\n]|-->/.test(request.description)) {
        throw new Error('description must be a single line without "-->"');
      }
      replacePreambleMarker(document, 'tree-description:', `<!-- tree-description: ${request.description} -->`);
    }
    if (name === 'tree_instruct') {
      if (typeof request.instructions !== 'string' || !request.instructions.trim()) {
        throw new Error('instructions must be a nonempty string');
      }
      const encoded = JSON.stringify(request.instructions).replace(/[<>&-]/g, char =>
        '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
      replacePreambleMarker(document, 'tree-instructions:', `<!-- tree-instructions:${encoded} -->`);
    }
    if (name === 'tree_retire') {
      replacePreambleMarker(document, 'task-tree-retired:', `<!-- task-tree-retired:${new Date().toISOString()} -->`);
    }
    if (name === 'tree_complete' || name === 'tree_done') {
      const updated = retire(document.todo, document.done, request);
      if (!ready(document.todo, document.done, externalState.done, now).some(candidate => candidate.id === request.id)) {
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
    ready: ready(result.document.todo, result.document.done, externalState.done, now),
  };
}

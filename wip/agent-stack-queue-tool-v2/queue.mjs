import { validateCheckpoint, validateResult } from './markdown.mjs';

function indexTasks(list, parent, index) {
  if (!['serial', 'parallel'].includes(list?.mode) || !Array.isArray(list.tasks)) {
    throw new Error('Expected a serial or parallel task list');
  }

  for (const task of list.tasks) {
    if (typeof task?.id !== 'string' || !task.id || index.has(task.id)) {
      throw new Error('Task IDs must be nonempty and unique');
    }
    index.set(task.id, { task, list, parent });
    if (task.children !== undefined) {
      indexTasks(task.children, task, index);
    }
  }
}

export function add(root, { anchor, level, position, task }) {
  const updated = structuredClone(root);
  if (updated?.mode !== 'serial') {
    throw new Error('The root list must be serial');
  }

  const index = new Map();
  indexTasks(updated, null, index);
  if (typeof task?.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(task.id) || index.has(task.id)) {
    throw new Error('The new task needs a valid, unique ID');
  }
  if (typeof task.label !== 'string' || !task.label.trim() || /[\r\n]/.test(task.label)) {
    throw new Error('The new task needs a single-line label');
  }
  if (!['head', 'next', 'tail'].includes(position)) {
    throw new Error('Unknown position: ' + position);
  }

  let target;
  const current = index.get(anchor);
  if (anchor === null && level === 'sibling' && position !== 'next') {
    target = updated;
  } else if (!current) {
    throw new Error('Unknown anchor: ' + anchor);
  } else if (level === 'child') {
    target = current.task.children ??= { mode: 'serial', tasks: [] };
  } else if (level === 'sibling') {
    target = current.list;
  } else if (level === 'parent' && current.parent) {
    target = index.get(current.parent.id).list;
  } else {
    throw new Error('Level is unavailable for this anchor: ' + level);
  }

  if (target.mode === 'parallel' && position !== 'tail') {
    throw new Error('Parallel lists accept additions at tail only');
  }
  if (position === 'next' && (level !== 'sibling' || !current)) {
    throw new Error('Next requires a running sibling');
  }

  let insertionIndex = target.tasks.length;
  if (position === 'head') {
    insertionIndex = 0;
  } else if (position === 'next') {
    insertionIndex = target.tasks.indexOf(current.task) + 1;
  }
  const inserted = { id: task.id, label: task.label };
  if (task.waiting !== undefined) inserted.waiting = task.waiting;
  if (Array.isArray(task.independentOf)) inserted.independentOf = [...task.independentOf];
  if (task.children !== undefined) inserted.children = structuredClone(task.children);
  if (task.result !== undefined) inserted.result = task.result;
  if (task.checkpoint !== undefined) inserted.checkpoint = structuredClone(task.checkpoint);
  target.tasks.splice(insertionIndex, 0, inserted);
  return updated;
}

function findTask(root, id) {
  if (typeof id !== 'string' || !id) {
    throw new Error('A task ID is required');
  }
  const index = new Map();
  indexTasks(root, null, index);
  if (!index.has(id)) {
    throw new Error('Unknown task: ' + id);
  }
  return index.get(id);
}

function normalizeTaskOptions(options, idName = 'id') {
  return typeof options === 'string' ? { [idName]: options } : (options ?? {});
}

function mutateTask(root, id, mutate) {
  const updated = structuredClone(root);
  const found = findTask(updated, id);
  mutate(found.task);
  return updated;
}

export function checkpoint(root, options, id) {
  const request = normalizeTaskOptions(options);
  const taskId = request.id ?? id;
  if (!request.id && typeof id === 'string') {
    request.id = id;
  }
  return mutateTask(root, taskId, task => {
    const state = {};
    if (Object.prototype.hasOwnProperty.call(request, 'result')) state.result = request.result;
    if (Object.prototype.hasOwnProperty.call(request, 'nextAction')) state.nextAction = request.nextAction;
    if (Object.prototype.hasOwnProperty.call(request, 'contextLinks')) state.contextLinks = request.contextLinks;
    if (Object.prototype.hasOwnProperty.call(request, 'externalAction')) state.externalAction = request.externalAction;
    validateCheckpoint(state);
    task.checkpoint = {
      ...(task.checkpoint && typeof task.checkpoint === 'object' ? task.checkpoint : {}),
      ...structuredClone(state),
    };
  });
}

export function wait(root, options, condition) {
  let request = normalizeTaskOptions(options);
  if (typeof options === 'string') {
    request = { id: options, condition };
  } else if (typeof condition === 'string' && request.condition === undefined) {
    request.condition = condition;
  }
  if (typeof request.condition !== 'string' || !request.condition.trim() || /[\r\n]/.test(request.condition)) {
    throw new Error('A single-line wait condition is required');
  }
  return mutateTask(root, request.id, task => {
    task.waiting = request.condition.trim();
  });
}

export function unblock(root, options) {
  const request = normalizeTaskOptions(options);
  return mutateTask(root, request.id, task => {
    delete task.waiting;
  });
}

export function retire(todo, done, options, result) {
  let request = typeof options === 'string'
    ? { id: options, result }
    : (options ?? {});
  if (typeof request.result === 'undefined' && result !== undefined) {
    request.result = result;
  }
  if (!request.id) {
    throw new Error('A task ID is required');
  }
  const updatedTodo = structuredClone(todo);
  const updatedDone = structuredClone(done);
  if (updatedDone?.mode !== 'serial') {
    throw new Error('The Done root list must be serial');
  }
  const index = new Map();
  indexTasks(updatedTodo, null, index);
  const found = index.get(request.id);
  if (!found) {
    throw new Error('Unknown task: ' + request.id);
  }
  if (found.task.children?.tasks?.length) {
    throw new Error('Cannot retire task with unfinished children: ' + request.id);
  }
  if (found.task.waiting) {
    throw new Error('Cannot retire waiting task: ' + request.id);
  }
  validateResult(request.result);

  const ancestors = [];
  let parent = found.parent;
  while (parent) {
    ancestors.unshift(parent);
    const parentFound = index.get(parent.id);
    parent = parentFound?.parent ?? null;
  }

  const doneIndex = new Map();
  indexTasks(updatedDone, null, doneIndex);
  const usedIds = new Set([...index.keys(), ...doneIndex.keys()]);
  for (const ancestor of ancestors) {
    if (!ancestor.temporaryId) continue;
    const base = 'task-' + ancestor.id.slice(1);
    let id = base;
    let suffix = 1;
    while (usedIds.has(id)) id = base + '-' + suffix++;
    usedIds.add(id);
    ancestor.id = id;
    delete ancestor.temporaryId;
  }

  found.list.tasks.splice(found.list.tasks.indexOf(found.task), 1);
  let target = updatedDone;
  for (const ancestor of ancestors) {
    let task = target.tasks.find(candidate => candidate.id === ancestor.id);
    if (!task) {
      task = structuredClone(ancestor);
      delete task.children;
      delete task.waiting;
      delete task.checkpoint;
      target.tasks.push(task);
    }
    const childMode = ancestor.children?.mode ?? 'serial';
    task.children ??= { mode: childMode, tasks: [] };
    task.children.mode = childMode;
    target = task.children;
  }
  if (target.mode !== found.list.mode) {
    target.mode = found.list.mode;
  }

  const completed = structuredClone(found.task);
  delete completed.waiting;
  delete completed.children;
  if (Object.prototype.hasOwnProperty.call(request, 'result')) {
    completed.result = request.result;
  }
  const existing = target.tasks.find(task => task.id === request.id);
  if (existing) {
    const existingChildren = existing.children;
    Object.assign(existing, completed);
    if (existingChildren) existing.children = existingChildren;
  } else {
    target.tasks.push(completed);
  }
  return { todo: updatedTodo, done: updatedDone };
}

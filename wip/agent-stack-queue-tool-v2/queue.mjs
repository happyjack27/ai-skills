import { validateCheckpoint, validateResult } from './markdown.mjs';

const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const CROSS_TASK_REF = /^tree:[a-z0-9][a-z0-9._-]{0,63}#[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const validDependency = (value) => typeof value === 'string' && (TASK_ID.test(value) || CROSS_TASK_REF.test(value));

export function indexTasks(list, parent, index) {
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
  if (Array.isArray(task.waitFor)) inserted.waitFor = [...task.waitFor];
  if (task.waitState) inserted.waitState = task.waitState;
  if (task.waitUntil) inserted.waitUntil = task.waitUntil;
  if (task.waitCondition) inserted.waitCondition = task.waitCondition;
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

export function waitFor(root, options, taskIds, done) {
  const request = typeof options === 'string'
    ? { id: options, waitFor: taskIds }
    : (options ?? {});
  if (!request.id) throw new Error('A task ID is required');
  if (!Array.isArray(request.waitFor) || !request.waitFor.length
      || new Set(request.waitFor).size !== request.waitFor.length
      || !request.waitFor.every(validDependency)) {
    throw new Error('waitFor must contain distinct valid task IDs');
  }
  if (request.timeoutAt !== undefined) request.waitUntil = request.timeoutAt;
  if (request.waitFor.includes(request.id)) {
    throw new Error('A task cannot wait for itself');
  }
  if (request.requiredState !== undefined && request.requiredState !== 'Done') {
    throw new Error('requiredState must be Done');
  }
  if (request.waitUntil !== undefined
      && (!Number.isFinite(Date.parse(request.waitUntil)) || /[\r\n]/.test(request.waitUntil))) {
    throw new Error('waitUntil must be an ISO timestamp');
  }
  if (request.waitCondition !== undefined
      && (typeof request.waitCondition !== 'string' || !request.waitCondition.trim())) {
    throw new Error('waitCondition must be a nonempty string');
  }

  const index = new Map();
  indexTasks(root, null, index);
  if (done) indexTasks(done, null, index);
  if (!index.has(request.id)) throw new Error('Unknown task: ' + request.id);
  for (const id of request.waitFor) {
    if (CROSS_TASK_REF.test(id)) continue;
    if (!index.has(id)) throw new Error('Unknown dependency task: ' + id);
  }

  // Reject direct cycles. Longer cycles are detected from the complete graph below.
  for (const id of request.waitFor) {
    if (CROSS_TASK_REF.test(id)) continue;
    const dependency = index.get(id).task;
    if (dependency.waitFor?.includes(request.id)) {
      throw new Error('Dependency cycle: ' + request.id + ' <-> ' + id);
    }
  }
  const updated = structuredClone(root);
  const updatedIndex = new Map();
  indexTasks(updated, null, updatedIndex);
  updatedIndex.get(request.id).task.waitFor = [...request.waitFor];
  if (request.requiredState !== undefined) updatedIndex.get(request.id).task.waitState = 'Done';
  else delete updatedIndex.get(request.id).task.waitState;
  if (request.waitUntil !== undefined) updatedIndex.get(request.id).task.waitUntil = request.waitUntil;
  else delete updatedIndex.get(request.id).task.waitUntil;
  if (request.waitCondition !== undefined) updatedIndex.get(request.id).task.waitCondition = request.waitCondition.trim();
  else delete updatedIndex.get(request.id).task.waitCondition;
  const visiting = new Set();
  const visited = new Set();
  const visit = (id) => {
    if (visiting.has(id)) throw new Error('Dependency cycle at task: ' + id);
    if (visited.has(id)) return;
    visiting.add(id);
    const found = updatedIndex.get(id);
    for (const dependency of found?.task.waitFor ?? []) {
      if (updatedIndex.has(dependency)) visit(dependency);
    }
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of updatedIndex.keys()) visit(id);
  return updated;
}

export function addWaitFor(root, options, done) {
  const request = typeof options === 'string'
    ? { id: options, waitFor: [] }
    : (options ?? {});
  const index = new Map();
  indexTasks(root, null, index);
  if (!index.has(request.id)) throw new Error('Unknown task: ' + request.id);
  const existing = index.get(request.id).task.waitFor ?? [];
  const additions = Array.isArray(request.waitFor) ? request.waitFor : [];
  if (!additions.length || additions.some(id => !validDependency(id))
      || new Set([...existing, ...additions]).size !== existing.length + additions.filter(id => !existing.includes(id)).length) {
    throw new Error('waitFor additions must contain distinct valid task IDs');
  }
  return waitFor(root, { id: request.id, waitFor: [...existing, ...additions.filter(id => !existing.includes(id))] }, undefined, done);
}

export function removeWaitFor(root, options) {
  const request = typeof options === 'string'
    ? { id: options, waitFor: [] }
    : (options ?? {});
  if (!request.id) throw new Error('A task ID is required');
  if (!Array.isArray(request.waitFor) || !request.waitFor.length
      || new Set(request.waitFor).size !== request.waitFor.length) {
    throw new Error('waitFor removals must contain distinct task IDs');
  }
  return mutateTask(root, request.id, task => {
    const remaining = (task.waitFor ?? []).filter(id => !request.waitFor.includes(id));
    if (remaining.length) task.waitFor = remaining;
    else delete task.waitFor;
  });
}

export function clearWaitFor(root, options) {
  const request = normalizeTaskOptions(options);
  return mutateTask(root, request.id, task => {
    delete task.waitFor;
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

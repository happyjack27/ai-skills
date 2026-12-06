// The Blocked view: every open task carrying a [waiting] condition.
function doneIds(done, externalDone = new Set()) {
  const ids = new Set();
  const collect = (list) => {
    for (const task of list?.tasks ?? []) {
      ids.add(task.id);
      if (task.children) collect(task.children);
    }
  };
  if (done) collect(done);
  for (const id of externalDone) ids.add(id);
  return ids;
}

export function blocked(todo, done, externalDone = new Set(), externalMissing = new Set(), path = [], now = Date.now()) {
  if (Array.isArray(externalDone)) {
    path = externalDone;
    externalDone = new Set();
  }
  const completed = doneIds(done, externalDone);
  return todo.tasks.flatMap(task => [
    ...(task.waiting !== undefined ? [{ id: task.id, label: task.label, waiting: task.waiting, path: [...path, task.id] }] : []),
    ...(task.waitFor?.filter(id => !completed.has(id)).length
      ? [{
          id: task.id,
          label: task.label,
          waitFor: task.waitFor.filter(id => !completed.has(id)),
          dependencyStatus: Object.fromEntries(task.waitFor.map(id =>
            [id, completed.has(id) ? 'done'
              : task.waitUntil && Date.parse(task.waitUntil) <= now ? 'timedout'
              : externalMissing.has(id) ? 'missing'
              : 'blocked']
          )),
          path: [...path, task.id],
        }]
      : []),
    ...(task.children ? blocked(task.children, done, externalDone, externalMissing, [...path, task.id], now) : []),
  ]);
}

function readyTask(task, parentPath, completed, now = Date.now()) {
  if (task.waiting !== undefined) {
    return [];
  }
  if (task.waitUntil && Date.parse(task.waitUntil) <= now) {
    return [];
  }
  if (task.waitFor?.some(id => !completed.has(id))) {
    return [];
  }

  const path = [...parentPath, task.id];
  if (task.children === undefined) {
    return [{ id: task.id, action: 'run', path }];
  }

  const candidates = readyList(task.children, path, completed, now);
  if (task.children.tasks.length === 0) {
    return [{ id: task.id, action: 'verify', path }];
  }
  return candidates;
}

function readyList(list, parentPath, completed, now = Date.now()) {
  if (!['serial', 'parallel'].includes(list?.mode) || !Array.isArray(list.tasks)) {
    throw new Error('Expected a serial or parallel task list');
  }

  if (list.mode === 'parallel') {
    return list.tasks.flatMap(task => readyTask(task, parentPath, completed, now));
  }

  const unresolved = [];
  for (const task of list.tasks) {
    const independentOf = Array.isArray(task.independentOf) ? task.independentOf : [];
    if (unresolved.every(id => independentOf.includes(id))) {
      const candidates = readyTask(task, parentPath, completed, now);
      if (candidates.length > 0) {
        return candidates;
      }
    }
    unresolved.push(task.id);
  }
  return [];
}

export function ready(todo, done, externalDone = new Set(), now = Date.now()) {
  if (todo?.mode !== 'serial') {
    throw new Error('The root list must be serial');
  }
  return readyList(todo, [], doneIds(done, externalDone), now);
}

function readyTask(task, parentPath) {
  if (task.waiting !== undefined) {
    return [];
  }

  const path = [...parentPath, task.id];
  if (task.children === undefined) {
    return [{ id: task.id, action: 'run', path }];
  }

  const candidates = readyList(task.children, path);
  if (task.children.tasks.length === 0) {
    return [{ id: task.id, action: 'verify', path }];
  }
  return candidates;
}

function readyList(list, parentPath) {
  if (!['serial', 'parallel'].includes(list?.mode) || !Array.isArray(list.tasks)) {
    throw new Error('Expected a serial or parallel task list');
  }

  if (list.mode === 'parallel') {
    return list.tasks.flatMap(task => readyTask(task, parentPath));
  }

  const unresolved = [];
  for (const task of list.tasks) {
    const independentOf = Array.isArray(task.independentOf) ? task.independentOf : [];
    if (unresolved.every(id => independentOf.includes(id))) {
      const candidates = readyTask(task, parentPath);
      if (candidates.length > 0) {
        return candidates;
      }
    }
    unresolved.push(task.id);
  }
  return [];
}

export function ready(todo) {
  if (todo?.mode !== 'serial') {
    throw new Error('The root list must be serial');
  }
  return readyList(todo, []);
}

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
  if (typeof task?.id !== 'string' || !task.id || index.has(task.id)) {
    throw new Error('The new task needs a unique ID');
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
  target.tasks.splice(insertionIndex, 0, { id: task.id, label: task.label });
  return updated;
}

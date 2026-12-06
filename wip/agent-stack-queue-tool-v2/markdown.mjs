const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const CROSS_ID = /^tree:[a-z0-9][a-z0-9._-]{0,63}#[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const TASK_LINE = /^( *)(1\.|-) +(.+)$/;
const METADATA = /\s+<!--\s*(id|independent-of|wait-for|wait-state|wait-until|wait-condition|children|checkpoint|result):\s*(.*?)\s*-->/g;

function validText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function validateResult(value) {
  if (!validText(value)) {
    throw new Error('Result must be a nonempty string');
  }
}

export function validateCheckpoint(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || !Object.keys(value).length
      || Object.keys(value).some(key => !['result', 'nextAction', 'contextLinks', 'externalAction'].includes(key))) {
    throw new Error('Invalid checkpoint');
  }
  for (const [key, item] of Object.entries(value)) {
    if (key === 'contextLinks' ? !Array.isArray(item) || !item.every(validText) : !validText(item)) {
      throw new Error('Invalid checkpoint field: ' + key);
    }
  }
}

function metadataJson(value) {
  return JSON.stringify(value).replace(/[<>&-]/g, character =>
    '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
}

function walkLines(lines, visit) {
  let fence;
  for (const [index, line] of lines.entries()) {
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length
          && !marker[2].trim()) {
        fence = undefined;
      }
      visit(line, index, false);
    } else if (marker) {
      fence = marker[1];
      visit(line, index, false);
    } else {
      visit(line, index, true);
    }
  }
}

function parseTask(raw, section, lineNumber) {
  const fail = (message) => {
    throw new Error('Line ' + lineNumber + ': ' + message);
  };
  const metadata = new Map();
  const body = raw.replace(METADATA, (_match, key, value) => {
    if (metadata.has(key)) {
      fail('Duplicate ' + key + ' metadata');
    }
    metadata.set(key, value);
    return '';
  }).trim();
  const waiting = /\s+\[waiting\](?:[ \t]+(.*))?$/.exec(body);
  const label = (waiting ? body.slice(0, waiting.index) : body).trim();
  if (!label || label === '[waiting]') {
    fail('Expected a task label');
  }
  const id = metadata.get('id');
  if (id !== undefined && !ID.test(id)) {
    fail('Invalid task ID');
  }

  const task = { id: id ?? '~' + section + '-' + lineNumber, label };
  if (id === undefined) {
    task.temporaryId = true;
  }
  if (waiting) {
    if (!waiting[1]?.trim()) {
      fail('A waiting task needs an unblock condition');
    }
    task.waiting = waiting[1].trim();
  }
  if (metadata.has('independent-of')) {
    const references = metadata.get('independent-of').split(',').map((value) => value.trim());
    if (!references.every((reference) => ID.test(reference)) || new Set(references).size !== references.length) {
      fail('Invalid independent-of list');
    }
    task.independentOf = references;
  }
  if (metadata.has('wait-for')) {
    const references = metadata.get('wait-for').split(',').map((value) => value.trim()).filter(Boolean);
    if (!references.length || !references.every((reference) => ID.test(reference) || CROSS_ID.test(reference)) || new Set(references).size !== references.length) {
      fail('Invalid wait-for list');
    }
    task.waitFor = references;
  }
  if (metadata.has('wait-state')) {
    if (metadata.get('wait-state') !== 'Done') fail('Invalid wait-state; required state must be Done');
    task.waitState = 'Done';
  }
  if (metadata.has('wait-until')) {
    const value = metadata.get('wait-until');
    if (!Number.isFinite(Date.parse(value))) fail('Invalid wait-until timestamp');
    task.waitUntil = value;
  }
  if (metadata.has('wait-condition')) {
    const value = metadata.get('wait-condition');
    if (!value.trim()) fail('Invalid wait-condition');
    task.waitCondition = value.trim();
  }
  if (metadata.has('children')) {
    const mode = metadata.get('children');
    if (mode !== 'parallel' && mode !== 'serial') {
      fail('Invalid children list mode');
    }
    task.children = { mode, tasks: [] };
    task.explicitChildren = true;
  }
  for (const key of ['checkpoint', 'result']) {
    if (!metadata.has(key)) continue;
    let value;
    try {
      value = JSON.parse(metadata.get(key));
    } catch {
      fail('Invalid ' + key + ' JSON');
    }
    try {
      if (key === 'checkpoint') validateCheckpoint(value);
      else validateResult(value);
    } catch (error) {
      fail(error.message);
    }
    task[key] = value;
  }
  return task;
}

function parseSection(lines, section, offset) {
  const root = { mode: 'serial', tasks: [] };
  const parents = [];
  const ids = new Set();
  let pending = [];
  walkLines(lines, (line, index, active) => {
    const match = active && TASK_LINE.exec(line);
    if (!match) {
      if (active && /^\s*(?:\d+[.)]|[+*-])\s/.test(line)) {
        throw new Error('Line ' + (offset + index) + ': Use 1. or - for task markers with spaces for indentation');
      }
      pending.push(line);
      return;
    }

    const [, spaces, marker, label] = match;
    const number = offset + index;
    const indent = spaces.length;
    const mode = marker === '1.' ? 'serial' : 'parallel';
    while (parents.length && parents.at(-1).indent >= indent) {
      parents.pop();
    }
    const parent = parents.at(-1);
    if (indent !== (parent?.childIndent ?? 0)) {
      throw new Error('Line ' + number + ': Invalid task indentation');
    }
    const list = parent ? (parent.task.children ??= { mode, tasks: [] }) : root;
    if (list.mode !== mode) {
      throw new Error('Line ' + number + ': List markers must match their siblings or declared list mode');
    }
    const task = parseTask(label, section, number);
    if (ids.has(task.id)) {
      throw new Error('Line ' + number + ': Duplicate task ID ' + task.id);
    }
    ids.add(task.id);
    if (pending.length) {
      task.before = pending;
      pending = [];
    }
    list.tasks.push(task);
    parents.push({ task, indent, childIndent: indent + marker.length + 1 });
  });
  if (pending.length) {
    root.trailing = pending;
  }
  return root;
}

// Parse the task-tree subset of Markdown. Keep blank lines and prose in source
// order so rendering can preserve notes as well as the task lists.
export function parseMarkdown(text) {
  if (typeof text !== 'string') {
    throw new TypeError('Expected Markdown text');
  }
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const headings = [];
  walkLines(lines, (line, index, active) => {
    if (active && /^## (Todo|Done)\s*$/.test(line)) {
      headings.push({ line, index });
    }
  });
  if (headings.length !== 2 || headings[0].line.trimEnd() !== '## Todo'
      || headings[1].line.trimEnd() !== '## Done') {
    throw new Error('Expected one ## Todo heading followed by one ## Done heading');
  }
  const [todo, done] = headings;
  return {
    preamble: lines.slice(0, todo.index),
    todo: parseSection(lines.slice(todo.index + 1, done.index), 'todo', todo.index + 2),
    done: parseSection(lines.slice(done.index + 1), 'done', done.index + 2),
    newline,
  };
}

function renderList(list, indent, lines) {
  const marker = list.mode === 'serial' ? '1. ' : '- ';
  for (const task of list.tasks) {
    lines.push(...(task.before ?? []));
    let line = ' '.repeat(indent) + marker + task.label;
    if (task.waiting) {
      line += ' [waiting] ' + task.waiting;
    }
    if (!task.temporaryId) {
      line += ' <!-- id:' + task.id + ' -->';
    }
    if (task.independentOf?.length) {
      line += ' <!-- independent-of:' + task.independentOf.join(',') + ' -->';
    }
    if (task.waitFor?.length) {
      line += ' <!-- wait-for:' + task.waitFor.join(',') + ' -->';
    }
    if (task.waitState) line += ' <!-- wait-state:' + task.waitState + ' -->';
    if (task.waitUntil) line += ' <!-- wait-until:' + task.waitUntil + ' -->';
    if (task.waitCondition) line += ' <!-- wait-condition:' + task.waitCondition + ' -->';
    if (task.children && (task.explicitChildren || !task.children.tasks.length)) {
      line += ' <!-- children:' + task.children.mode + ' -->';
    }
    if (task.checkpoint !== undefined) {
      validateCheckpoint(task.checkpoint);
      line += ' <!-- checkpoint:' + metadataJson(task.checkpoint) + ' -->';
    }
    if (task.result !== undefined) {
      validateResult(task.result);
      line += ' <!-- result:' + metadataJson(task.result) + ' -->';
    }
    lines.push(line);
    if (task.children) {
      renderList(task.children, indent + marker.length, lines);
    }
  }
  lines.push(...(list.trailing ?? []));
}

export function renderMarkdown(document) {
  const lines = [...(document.preamble ?? []), '## Todo'];
  renderList(document.todo, 0, lines);
  lines.push('## Done');
  renderList(document.done, 0, lines);
  return lines.join(document.newline ?? '\n');
}

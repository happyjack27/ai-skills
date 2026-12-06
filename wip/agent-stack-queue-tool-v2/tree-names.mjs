import { mkdirSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseMarkdown } from './markdown.mjs';
import { blocked, ready } from './readiness.mjs';

const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MARKER = {
  description: /<!--\s*tree-description:\s*(.*?)\s*-->/,
  instructions: /<!--\s*tree-instructions:\s*(.*?)\s*-->/,
  retired: /<!--\s*task-tree-retired:\s*(.*?)\s*-->/,
};

export function decodeInstructions(value) {
  if (!value) return '';
  try {
    const parsed = JSON.parse(value);
    return typeof parsed === 'string' ? parsed : parsed?.text ?? '';
  } catch {
    return value;
  }
}

// Directory convention: tree "release-2026" lives at <root>/release-2026.md.
export function treesRoot() {
  return resolve(process.env.TASK_TREES_DIR || 'trees');
}

export function treeFile(name) {
  if (typeof name !== 'string' || !NAME.test(name) || name.endsWith('.') || name.includes('..')) {
    throw new Error('Invalid tree name: use lowercase letters, digits, ".", "_" or "-" (max 64, starting with a letter or digit)');
  }
  return join(treesRoot(), name + '.md');
}

// Replace `tree` with the resolved `file`; `file` stays the escape hatch.
export function resolveTreeFile(args) {
  if (!Object.hasOwn(args, 'tree')) return args;
  const { tree, ...rest } = args;
  const file = treeFile(tree);
  mkdirSync(treesRoot(), { recursive: true });
  return { ...rest, file };
}

// Read-only summary of every named tree: <!-- tree-description: ... --> is the description.
export async function listTrees() {
  const root = treesRoot();
  let entries;
  try {
    entries = await readdir(root);
  } catch (error) {
    if (error.code === 'ENOENT') return { trees: [] };
    throw error;
  }
  const trees = [];
  for (const entry of entries.sort()) {
    const name = entry.endsWith('.md') ? entry.slice(0, -3) : null;
    if (!name || !NAME.test(name)) continue;
    const file = join(root, entry);
    const text = await readFile(file, 'utf8');
    const claimed = await stat(file + '.claim').then(() => true, () => false);
    const summary = {
      name,
      file,
      description: MARKER.description.exec(text)?.[1] ?? '',
      instructions: decodeInstructions(MARKER.instructions.exec(text)?.[1]),
      retired: Boolean(MARKER.retired.exec(text)),
      claimed,
    };
    try {
      const document = parseMarkdown(text);
      summary.readyCount = ready(document.todo, document.done).length;
      summary.blockedCount = blocked(document.todo, document.done).length;
      summary.doneCount = document.done.tasks.length;
    } catch (error) {
      summary.error = error.message;
    }
    trees.push(summary);
  }
  return { trees };
}

export async function renderIndex() {
  const { trees } = await listTrees();
  const rows = trees.map(t => `| [${t.name}](docs/${t.name}.md) | ${t.description.replace(/\|/g, '\\|')} | ${t.instructions.replace(/\|/g, '\\|').replace(/\n/g, ' ')} | ${t.claimed ? 'claimed' : 'free'} | ${t.retired ? 'retired' : 'active'} | ${t.readyCount ?? 'error'} | ${t.blockedCount ?? ''} | ${t.doneCount ?? ''} |`);
  return `# Task tree index\n\n| Tree | Description | Agent instructions | Claim | State | Ready | Blocked | Done |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n${rows.join('\n')}`;
}

export async function renderTreeDoc(name) {
  const { trees } = await listTrees();
  const t = trees.find(item => item.name === name);
  if (!t) throw new Error('Unknown tree: ' + name);
  return `# Tree: ${t.name}\n\n${t.description || '(no description)'}\n\n## Agent instructions\n\n${t.instructions || '(none)'}\n\n- File: \`${t.file}\`\n- Claim: ${t.claimed ? 'claimed' : 'free'}\n- State: ${t.retired ? 'retired' : 'active'}\n- Ready tasks: ${t.readyCount ?? 'error: ' + t.error}\n- Blocked tasks: ${t.blockedCount ?? ''}; done: ${t.doneCount ?? ''}\n- Address with \`tree: "${t.name}"\``;
}

// Generated files let agents without MCP read the index: <root>/INDEX.md and <root>/docs/<name>.md.
export async function writeIndexFiles() {
  const root = treesRoot();
  await mkdir(join(root, 'docs'), { recursive: true });
  const { trees } = await listTrees();
  await writeFile(join(root, 'INDEX.md'), await renderIndex());
  for (const t of trees) await writeFile(join(root, 'docs', t.name + '.md'), await renderTreeDoc(t.name));
  return { index: join(root, 'INDEX.md'), docs: trees.map(t => join(root, 'docs', t.name + '.md')) };
}

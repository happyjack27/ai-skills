import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMarkdown, renderMarkdown } from './markdown.mjs';

test('reads the current build tree and preserves prose, links, and list modes', async () => {
  const file = new URL('./agents/build-task-tree.md', import.meta.url);
  const text = await readFile(file, 'utf8');
  const tree = parseMarkdown(text);
  assert.equal(tree.todo.mode, 'serial');
  assert.equal(tree.done.mode, 'serial');
  assert.ok(tree.todo.tasks.length || tree.done.tasks.length);
  assert.equal(renderMarkdown(tree), text);
});

test('reads linked tasks and annotations, keeping empty declared child groups for verification', () => {
  const text = [
    '# Example',
    '',
    '## Todo',
    '',
    'Notes for this queue.',
    '',
    '1. Gather [evidence](result.md) <!-- id:gather -->',
    '   - Ask [the reviewer](https://example.com) [waiting] Review returns <!-- id:review -->',
    '   - Scan history <!-- id:history --> <!-- children:serial -->',
    '   Detailed note under the parent.',
    '1. Draft docs <!-- id:docs --> <!-- independent-of:gather,research -->',
    '',
    '## Done',
    '',
    '1. Gather [evidence](result.md) <!-- id:gather -->',
    '   - Read draft <!-- id:read -->',
    '',
  ].join('\r\n');
  const tree = parseMarkdown(text);
  const [gather, docs] = tree.todo.tasks;
  assert.equal(gather.id, 'gather');
  assert.equal(gather.label, 'Gather [evidence](result.md)');
  assert.equal(gather.children.mode, 'parallel');
  assert.equal(gather.children.tasks[0].waiting, 'Review returns');
  assert.deepEqual(gather.children.tasks[1].children, { mode: 'serial', tasks: [] });
  assert.deepEqual(docs.independentOf, ['gather', 'research']);
  assert.equal(tree.done.tasks[0].id, 'gather');
  assert.equal(renderMarkdown(tree), text);
});

test('ignores fenced headings and lists while preserving those lines in place', () => {
  const fence = '```';
  const text = [
    '# Example',
    '## Todo',
    '1. First action',
    '   ' + fence + 'markdown',
    '## Done',
    '- This is an example',
    '   ' + fence,
    '   - Child action',
    '1. Second action',
    '## Done',
  ].join('\n');
  const tree = parseMarkdown(text);
  assert.equal(tree.todo.tasks.length, 2);
  assert.equal(tree.todo.tasks[0].children.tasks.length, 1);
  assert.equal(tree.done.tasks.length, 0);
  assert.equal(renderMarkdown(tree), text);
  assert.deepEqual(parseMarkdown(text), tree);
});

test('rejects malformed lists and annotations rather than guessing intent', () => {
  const wrap = (line) => '## Todo\n' + line + '\n## Done';
  assert.throws(() => parseMarkdown(wrap('1. First\n- Second')), /List markers/);
  assert.throws(() => parseMarkdown(wrap('1. Parent\n     - Child')), /Invalid task indentation/);
  assert.throws(() => parseMarkdown(wrap('1. First [waiting]')), /unblock condition/);
  assert.throws(() => parseMarkdown(wrap('1. First <!-- id:x -->\n1. Second <!-- id:x -->')), /Duplicate task ID/);
  assert.throws(() => parseMarkdown(wrap('1. First <!-- independent-of:a,a -->')), /Invalid independent-of/);
  assert.throws(() => parseMarkdown(wrap('1. First <!-- children:serial -->\n   - Child')), /declared list mode/);
  assert.throws(() => parseMarkdown('## Done\n## Todo'), /Expected one/);
});

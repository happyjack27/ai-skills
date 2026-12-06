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

test('round-trips multiple task dependencies', () => {
  const text = '## Todo\n\n1. Publish <!-- id:publish --> <!-- wait-for:build,test -->\n\n## Done';
  const tree = parseMarkdown(text);
  assert.deepEqual(tree.todo.tasks[0].waitFor, ['build', 'test']);
  assert.equal(renderMarkdown(tree), text);
});

test('round-trips cross-tree dependency references', () => {
  const text = '## Todo\n\n1. Publish <!-- id:publish --> <!-- wait-for:tree:builds#task-1,tree:tests#task-2 -->\n\n## Done';
  const tree = parseMarkdown(text);
  assert.deepEqual(tree.todo.tasks[0].waitFor, ['tree:builds#task-1', 'tree:tests#task-2']);
  assert.equal(renderMarkdown(tree), text);
});

test('round-trips dependency required state, timeout and condition', () => {
  const text = '## Todo\n\n1. Publish <!-- id:publish --> <!-- wait-for:build --> <!-- wait-state:Done --> <!-- wait-until:2026-12-31T00:00:00Z --> <!-- wait-condition:Publish window closes -->\n\n## Done';
  const tree = parseMarkdown(text);
  assert.equal(tree.todo.tasks[0].waitState, 'Done');
  assert.equal(tree.todo.tasks[0].waitUntil, '2026-12-31T00:00:00Z');
  assert.equal(tree.todo.tasks[0].waitCondition, 'Publish window closes');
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
  assert.throws(() => parseMarkdown(wrap('1. First <!-- checkpoint:{bad} -->')), /Invalid checkpoint JSON/);
  assert.throws(() => parseMarkdown(wrap('1. First <!-- checkpoint:{"nextAction":42} -->')), /Invalid checkpoint field/);
  assert.throws(() => parseMarkdown(wrap('1. First <!-- result:null -->')), /Result must be/);
  assert.throws(() => parseMarkdown(wrap('1. First <!-- result:"a" --> <!-- result:"b" -->')), /Duplicate result/);
  assert.throws(() => parseMarkdown('## Done\n## Todo'), /Expected one/);
});

test('checkpoint and result metadata round-trip safely through Markdown comments', () => {
  const tree = parseMarkdown('## Todo\n1. Task <!-- id:task -->\n## Done\n');
  tree.todo.tasks[0].checkpoint = {
    nextAction: 'Check --> then <verify>\nContinue',
    contextLinks: ['[notes](some--path.md)'],
  };
  tree.todo.tasks[0].result = '[result](some--path.md)';
  const text = renderMarkdown(tree);
  assert.deepEqual(parseMarkdown(text).todo.tasks[0].checkpoint, tree.todo.tasks[0].checkpoint);
  assert.equal(parseMarkdown(text).todo.tasks[0].result, tree.todo.tasks[0].result);
  assert.doesNotMatch(text, /some--path/);
  assert.equal(renderMarkdown(parseMarkdown(text)), text);
});

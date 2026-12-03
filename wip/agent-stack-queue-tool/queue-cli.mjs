import { readFile } from 'node:fs/promises';
import { parseMarkdown } from './markdown.mjs';
import { add } from './queue.mjs';
import { ready } from './readiness.mjs';

async function run([command, file, section, ...extra]) {
  if (command === 'add' && file === undefined) {
    process.stdin.setEncoding('utf8');
    let input = '';
    for await (const chunk of process.stdin) {
      input += chunk;
    }
    const { tree, ...request } = JSON.parse(input);
    return { tree: add(tree, request) };
  }

  if (command === 'read' && file && [undefined, 'Todo', 'Done'].includes(section) && extra.length === 0) {
    const document = parseMarkdown(await readFile(file, 'utf8'));
    return { tree: section === 'Done' ? document.done : document.todo };
  }

  if (command === 'ready' && file && section === undefined) {
    const { todo } = parseMarkdown(await readFile(file, 'utf8'));
    return { tasks: ready(todo) };
  }

  throw new Error('Usage: queue-cli.mjs add < request.json | read <tree.md> [Todo|Done] | ready <tree.md>');
}

try {
  console.log(JSON.stringify(await run(process.argv.slice(2))));
} catch (error) {
  console.error(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
}

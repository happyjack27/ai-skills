// Test-only adapter for exercising low-level store operations across processes.
import { readFile } from 'node:fs/promises';
import { parseMarkdown } from './markdown.mjs';
import { add, checkpoint, retire, unblock, wait } from './queue.mjs';
import { ready } from './readiness.mjs';
import { claimTree, getRevision, mutateTree, recoverTree, releaseTree, verifyClaim } from './queue-store.mjs';

async function run([command, file, section, ...extra]) {
  if (command === 'recover' && file && section === '--confirmed-inactive' && extra.length === 0) {
    return recoverTree(file, true);
  }
  if (command === 'claim' && file) {
    const runId = section;
    if (!runId) throw new Error('Usage: queue-cli.mjs claim <tree.md> <run-id>');
    return claimTree(file, runId);
  }

  if (command === 'release' && file) {
    const runId = section;
    if (!runId) throw new Error('Usage: queue-cli.mjs release <tree.md> <run-id>');
    return releaseTree(file, runId);
  }

  if (command === 'revision' && file && section === undefined) {
    return { revision: await getRevision(file) };
  }

  if (command === 'verify-claim' && file) {
    const [runId, revision] = [section, extra[0]];
    if (!runId) throw new Error('Usage: queue-cli.mjs verify-claim <tree.md> <run-id> [revision]');
    return verifyClaim(file, runId, revision === undefined ? undefined : Number(revision));
  }

  if (['add', 'checkpoint', 'wait', 'unblock', 'retire'].includes(command) && file) {
    process.stdin.setEncoding('utf8');
    let input = '';
    for await (const chunk of process.stdin) {
      input += chunk;
    }
    const request = JSON.parse(input);
    const { run: runId, revision, operationId, ...operation } = request;
    if (!runId) throw new Error('A run ID is required');
    if (revision === undefined) throw new Error('An expected revision is required');
    return mutateTree(file, runId, revision, operationId, document => {
      if (command === 'add') {
        document.todo = add(document.todo, request);
      } else if (command === 'checkpoint') {
        document.todo = checkpoint(document.todo, request);
      } else if (command === 'wait') {
        document.todo = wait(document.todo, request);
      } else if (command === 'unblock') {
        document.todo = unblock(document.todo, request);
      } else {
        const updated = retire(document.todo, document.done, request);
        document.todo = updated.todo;
        document.done = updated.done;
      }
    }, { command, request: operation });
  }
  if (command === 'add' && file === undefined) {
    process.stdin.setEncoding('utf8');
    let input = '';
    for await (const chunk of process.stdin) {
      input += chunk;
    }
    const { tree, ...request } = JSON.parse(input);
    return { tree: add(tree, request) };
  }

  if (['checkpoint', 'wait', 'unblock'].includes(command) && file === undefined) {
    process.stdin.setEncoding('utf8');
    let input = '';
    for await (const chunk of process.stdin) {
      input += chunk;
    }
    const { tree, ...request } = JSON.parse(input);
    if (command === 'checkpoint') return { tree: checkpoint(tree, request) };
    if (command === 'wait') return { tree: wait(tree, request) };
    return { tree: unblock(tree, request) };
  }

  if (command === 'retire' && file === undefined) {
    process.stdin.setEncoding('utf8');
    let input = '';
    for await (const chunk of process.stdin) {
      input += chunk;
    }
    const { todo, done, ...request } = JSON.parse(input);
    return retire(todo, done, request);
  }

  if (command === 'read' && file && [undefined, 'Todo', 'Done'].includes(section) && extra.length === 0) {
    const document = parseMarkdown(await readFile(file, 'utf8'));
    return { tree: section === 'Done' ? document.done : document.todo };
  }

  if (command === 'ready' && file && section === undefined) {
    const { todo } = parseMarkdown(await readFile(file, 'utf8'));
    return { tasks: ready(todo) };
  }

  throw new Error('Usage: queue-cli.mjs add|checkpoint|wait|unblock|retire [<tree.md>] < request.json | claim|verify-claim|revision|release <tree.md> [run-id] [revision] | recover <tree.md> --confirmed-inactive | read <tree.md> [Todo|Done] | ready <tree.md>');
}

try {
  console.log(JSON.stringify(await run(process.argv.slice(2))));
} catch (error) {
  console.error(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
}

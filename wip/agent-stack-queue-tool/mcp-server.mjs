import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { parseMarkdown } from './markdown.mjs';
import { ready } from './readiness.mjs';
import { add, checkpoint, retire, unblock, wait } from './queue.mjs';
import { claimTree, mutateTree, recoverTree, releaseTree } from './queue-store.mjs';

const tools = [
  { name: 'queue_claim', description: 'Claim a Markdown task tree', inputSchema: { type: 'object', required: ['file', 'run'], properties: { file: { type: 'string' }, run: { type: 'string' } } } },
  { name: 'queue_read', description: 'Read Todo or Done from a Markdown task tree', inputSchema: { type: 'object', required: ['file'], properties: { file: { type: 'string' }, section: { enum: ['Todo', 'Done'] } } } },
  { name: 'queue_ready', description: 'Return runnable tasks from a Markdown task tree', inputSchema: { type: 'object', required: ['file'], properties: { file: { type: 'string' } } } },
  { name: 'queue_add', description: 'Add a task to a claimed Markdown task tree', inputSchema: { type: 'object', required: ['file', 'run', 'revision', 'operationId', 'anchor', 'level', 'position', 'task'], properties: { file: { type: 'string' }, run: { type: 'string' }, revision: { type: 'integer' }, operationId: { type: 'string' }, anchor: { type: ['string', 'null'] }, level: { enum: ['child', 'sibling', 'parent'] }, position: { enum: ['head', 'next', 'tail'] }, task: { type: 'object' } } } },
  { name: 'queue_checkpoint', description: 'Checkpoint a task in a claimed Markdown task tree', inputSchema: { type: 'object', required: ['file', 'run', 'revision', 'operationId', 'id'], properties: { file: { type: 'string' }, run: { type: 'string' }, revision: { type: 'integer' }, operationId: { type: 'string' }, id: { type: 'string' }, result: { type: 'string' }, nextAction: { type: 'string' }, contextLinks: { type: 'array', items: { type: 'string' } }, externalAction: { type: 'string' } } } },
  { name: 'queue_wait', description: 'Mark a task waiting', inputSchema: { type: 'object', required: ['file', 'run', 'revision', 'operationId', 'id', 'condition'], properties: { file: { type: 'string' }, run: { type: 'string' }, revision: { type: 'integer' }, operationId: { type: 'string' }, id: { type: 'string' }, condition: { type: 'string' } } } },
  { name: 'queue_unblock', description: 'Clear a task waiting marker', inputSchema: { type: 'object', required: ['file', 'run', 'revision', 'operationId', 'id'], properties: { file: { type: 'string' }, run: { type: 'string' }, revision: { type: 'integer' }, operationId: { type: 'string' }, id: { type: 'string' } } } },
  { name: 'queue_retire', description: 'Move a completed task to Done', inputSchema: { type: 'object', required: ['file', 'run', 'revision', 'operationId', 'id', 'result'], properties: { file: { type: 'string' }, run: { type: 'string' }, revision: { type: 'integer' }, operationId: { type: 'string' }, id: { type: 'string' }, result: { type: 'string', minLength: 1 } } } },
  { name: 'queue_release', description: 'Release a Markdown task tree claim', inputSchema: { type: 'object', required: ['file', 'run'], properties: { file: { type: 'string' }, run: { type: 'string' } } } },
  { name: 'queue_recover', description: 'Recover a transaction lock after confirming its writer is inactive', inputSchema: { type: 'object', required: ['file', 'confirmedInactive'], properties: { file: { type: 'string' }, confirmedInactive: { const: true } } } },
];

async function mutate(name, args, mutateDocument) {
  const { file, run, revision, operationId, ...request } = args;
  return mutateTree(file, run, revision, operationId, mutateDocument, { command: name, request });
}

async function callTool(name, args) {
  if (name === 'queue_claim') return claimTree(args.file, args.run);
  if (name === 'queue_read') {
    const document = parseMarkdown(await readFile(args.file, 'utf8'));
    return args.section === 'Done' ? document.done : document.todo;
  }
  if (name === 'queue_ready') {
    const document = parseMarkdown(await readFile(args.file, 'utf8'));
    return { tasks: ready(document.todo) };
  }
  if (name === 'queue_release') return releaseTree(args.file, args.run);
  if (name === 'queue_recover') return recoverTree(args.file, args.confirmedInactive);
  if (name === 'queue_add') return mutate('add', args, document => {
    document.todo = add(document.todo, args);
  });
  if (name === 'queue_checkpoint') return mutate('checkpoint', args, document => {
    document.todo = checkpoint(document.todo, args);
  });
  if (name === 'queue_wait') return mutate('wait', args, document => {
    document.todo = wait(document.todo, args);
  });
  if (name === 'queue_unblock') return mutate('unblock', args, document => {
    document.todo = unblock(document.todo, args);
  });
  if (name === 'queue_retire') return mutate('retire', args, document => {
    const updated = retire(document.todo, document.done, args);
    document.todo = updated.todo;
    document.done = updated.done;
  });
  throw new Error('Unknown tool: ' + name);
}

function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

const readline = createInterface({ input: process.stdin, terminal: false });
readline.on('line', async line => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch (error) {
    reply(null, { isError: true, content: [{ type: 'text', text: error.message }] });
    return;
  }
  try {
    if (message.method === 'initialize') {
      reply(message.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'agent-stack-queue', version: '1.0.0' },
      });
    } else if (message.method === 'tools/list') {
      reply(message.id, { tools });
    } else if (message.method === 'tools/call') {
      const value = await callTool(message.params.name, message.params.arguments ?? {});
      reply(message.id, { content: [{ type: 'text', text: JSON.stringify(value) }], isError: false });
    } else if (message.id !== undefined) {
      reply(message.id, { error: { code: -32601, message: 'Method not found' } });
    }
  } catch (error) {
    reply(message.id, { content: [{ type: 'text', text: error.message }], isError: true });
  }
});

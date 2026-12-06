import { createInterface } from 'node:readline';
import { callAgentTool } from './agent-api.mjs';
import { listTrees, renderIndex, renderTreeDoc } from './tree-names.mjs';
import { agentTools } from './tool-schema.mjs';

function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

function protocolError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');
}

const readline = createInterface({ input: process.stdin, terminal: false });
readline.on('line', async line => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    protocolError(null, -32700, 'Parse error');
    return;
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)
      || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    protocolError(message?.id ?? null, -32600, 'Invalid request');
    return;
  }
  if (message.id === undefined) return;
  try {
    if (message.method === 'initialize') {
      reply(message.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'agent-stack-queue', version: '1.0.0' },
      });
    } else if (message.method === 'tools/list') {
      reply(message.id, { tools: agentTools });
    } else if (message.method === 'resources/list') {
      const { trees } = await listTrees();
      reply(message.id, { resources: [
        { uri: 'trees://index', name: 'Task tree index', mimeType: 'text/markdown' },
        ...trees.map(t => ({
          uri: 'trees://' + t.name,
          name: t.name,
          description: [t.description, t.instructions].filter(Boolean).join(' | '),
          mimeType: 'text/markdown',
        })),
      ] });
    } else if (message.method === 'resources/read') {
      const uri = message.params?.uri;
      if (typeof uri !== 'string' || !uri.startsWith('trees://')) throw new Error('Unknown resource');
      const name = uri.slice('trees://'.length);
      const text = name === 'index' ? await renderIndex() : await renderTreeDoc(name);
      reply(message.id, { contents: [{ uri, mimeType: 'text/markdown', text }] });
    } else if (message.method === 'ping') {
      reply(message.id, {});
    } else if (message.method === 'tools/call') {
      const value = await callAgentTool(message.params.name, message.params.arguments ?? {});
      reply(message.id, { content: [{ type: 'text', text: JSON.stringify(value) }], isError: false });
    } else {
      protocolError(message.id, -32601, 'Method not found');
    }
  } catch (error) {
    if (message.method === 'tools/call') {
      reply(message.id, { content: [{ type: 'text', text: error.message }], isError: true });
    } else {
      protocolError(message.id, -32603, 'Internal error');
    }
  }
});

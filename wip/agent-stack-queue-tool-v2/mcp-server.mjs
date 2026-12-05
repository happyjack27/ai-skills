import { createInterface } from 'node:readline';
import { callAgentTool } from './agent-api.mjs';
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
        capabilities: { tools: {} },
        serverInfo: { name: 'agent-stack-queue', version: '1.0.0' },
      });
    } else if (message.method === 'tools/list') {
      reply(message.id, { tools: agentTools });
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

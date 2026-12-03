import { equal, match } from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('MCP server lists and calls queue operations', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'queue-mcp-'));
  const file = join(directory, 'tree.md');
  await writeFile(file, '# Example\n\n## Todo\n\n1. One <!-- id:one -->\n\n## Done\n', 'utf8');
  const server = fileURLToPath(new URL('./mcp-server.mjs', import.meta.url));
  const child = spawn(process.execPath, [server], { stdio: ['pipe', 'pipe', 'inherit'] });
  const responses = [];
  child.stdout.setEncoding('utf8');
  let buffer = '';
  child.stdout.on('data', chunk => {
    buffer += chunk;
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
      responses.push(JSON.parse(buffer.slice(0, newline)));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  });

  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
  await waitForResponses(responses, 1);
  equal(responses[0].result.serverInfo.name, 'agent-stack-queue');

  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
  await waitForResponses(responses, 2);
  match(responses[1].result.tools.map(tool => tool.name).join(','), /queue_claim/);

  child.stdin.write(JSON.stringify({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'queue_claim', arguments: { file, run: 'run-a' } },
  }) + '\n');
  await waitForResponses(responses, 3);
  equal(responses[2].result.isError, false);

  child.stdin.end();
  await new Promise(resolve => child.once('exit', resolve));
  await rm(directory, { recursive: true, force: true });
});

async function waitForResponses(responses, count) {
  for (let attempt = 0; attempt < 100 && responses.length < count; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  equal(responses.length, count);
}

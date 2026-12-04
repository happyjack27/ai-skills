import { callAgentTool } from './agent-api.mjs';

try {
  const [command, ...extra] = process.argv.slice(2);
  if (!command || extra.length) throw new Error('Usage: queue-cli.mjs <operation> < request.json');
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const result = await callAgentTool('tree_' + command, JSON.parse(input));
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
}

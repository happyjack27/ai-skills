import { add } from './queue.mjs';

try {
  if (process.argv[2] !== 'add' || process.argv.length !== 3) {
    throw new Error('Usage: node queue-cli.mjs add < request.json');
  }
  process.stdin.setEncoding('utf8');
  let input = '';
  for await (const chunk of process.stdin) {
    input += chunk;
  }
  const { tree, ...request } = JSON.parse(input);
  console.log(JSON.stringify({ tree: add(tree, request) }));
} catch (error) {
  console.error(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
}

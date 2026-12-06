import { randomUUID } from 'node:crypto';
import { inspectReady, inspectAllReady, planAllDispatch, planDispatch, executeDispatchOnce, dispatchEnabled, watchDispatch, watchAllDispatch } from './dispatch.mjs';

function usage() {
  throw new Error('Usage: dispatch-cli.mjs (--file <absolute.md> | --tree <name> | --all-trees) [--launcher dry-run|local-cli|github-issue|actions] [--concurrency <n>] [--execute] [--watch] [--interval <ms>] [--ticks <n>] [--opt-in]');
}

const args = process.argv.slice(2);
const options = {};
for (let index = 0; index < args.length; index += 1) {
  const key = args[index];
  if (!key.startsWith('--') || index + 1 >= args.length
      && key !== '--execute' && key !== '--watch' && key !== '--all-trees' && key !== '--opt-in') usage();
  if (key === '--execute' || key === '--watch' || key === '--all-trees' || key === '--opt-in') {
    options[key.slice(2)] = true;
    continue;
  }
  const value = args[++index];
  if (!value) usage();
  options[key.slice(2)] = value;
}

if (!(options.file || options.tree || options['all-trees']) || options.execute && !options.launcher) usage();
if (options.launcher && !['dry-run', 'local-cli', 'github-issue', 'actions'].includes(options.launcher)) usage();

try {
  if (options['all-trees']) {
    if (options.watch) {
      const ticks = await watchAllDispatch({
        execute: options.execute,
        launcher: options.launcher ?? 'dry-run',
        concurrency: options.concurrency === undefined ? 1 : Number(options.concurrency),
        intervalMs: options.interval === undefined ? 1000 : Number(options.interval),
        maxTicks: options.ticks === undefined ? Infinity : Number(options.ticks),
        dispatchOptInOnly: options['opt-in'],
      });
      process.stdout.write(JSON.stringify(ticks));
    } else {
      const ready = await inspectAllReady({
        dispatchOptInOnly: options['opt-in'],
      });
      const plans = planAllDispatch(
        ready,
        options.launcher ?? 'dry-run',
        options.concurrency === undefined ? 1 : Number(options.concurrency),
      );
      process.stdout.write(JSON.stringify(plans));
    }
  } else {
  const address = options.file ? { file: options.file } : { tree: options.tree };
  if (options.execute && !(await dispatchEnabled(address))) {
    throw new Error('Dispatch is not enabled for this tree; add <!-- task-tree-dispatch:true -->');
  }
  const ready = await inspectReady(address, 'dispatch-' + randomUUID());
  const name = options.tree ?? options.file;
  if (options.watch) {
    const ticks = await watchDispatch(address, {
      execute: options.execute,
      launcher: options.launcher ?? 'dry-run',
      concurrency: options.concurrency === undefined ? 1 : Number(options.concurrency),
      intervalMs: options.interval === undefined ? 1000 : Number(options.interval),
      maxTicks: options.ticks === undefined ? Infinity : Number(options.ticks),
    });
    process.stdout.write(JSON.stringify(ticks));
  } else {
    const plans = planDispatch(name, ready, options.launcher ?? 'dry-run', {
      concurrency: options.concurrency === undefined ? 1 : Number(options.concurrency),
    });
    if (!options.execute) {
      process.stdout.write(JSON.stringify(plans));
    } else {
      const results = [];
      for (const plan of plans) {
        results.push(await executeDispatchOnce(address, plan));
      }
      process.stdout.write(JSON.stringify(results));
    }
  }
  }
} catch (error) {
  console.error(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
}

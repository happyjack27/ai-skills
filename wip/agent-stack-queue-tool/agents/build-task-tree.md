# Build deterministic agent task tree tooling

## Todo

Run and record the relevant [verification checks](../verification.md) before
retiring each task.

## Done

1. Compare single-agent and bounded parallel runs before enabling resource permits
   - [bounded-run comparison fixture](../parallel-comparison.test.mjs)
   - Evaluate [worker permits and Working Memory handoffs](../coordination-notes.md)
1. Run the complex-work acceptance fixture and independently verify the result
   - [interruption, wait, join, and independent work fixture](../complex-work.test.mjs)
1. Expose the same operations as callable MCP tools
   - [stdio MCP server](../mcp-server.mjs)
   - [tool listing and call checks](../mcp-server.test.mjs)
1. Add claim-aware writes
   1. Check claim ownership and file revision before every mutation
   1. Verify recovery from conflicting and interrupted writes
1. Connect Markdown mutations to the JSON CLI
   1. Exercise claim, read, add, checkpoint, wait, unblock, retire, and release end to end
1. Implement JSON queue operations
   - [checkpoint, wait, unblock, and retire](../queue.mjs)
   - [CLI operation entry points](../queue-cli.mjs)
   - [focused operation checks](../queue-operations.test.mjs)
1. Establish the first deterministic operation
   1. Implement [relative insertion](../queue.mjs) over a task-list snapshot
   1. Expose insertion through a [JSON CLI](../queue-cli.mjs)
   1. Verify placement and error handling with [focused tests](../queue.test.mjs)
1. Verify insertion and the separate-process CLI ([checks](../queue.test.mjs))
1. Build read-only queue functions
   - [Parse and render the Markdown tree](markdown-adapter.md)
   - [Compute runnable tasks and parallel joins](readiness.md)
1. Join the read-only work and verify `read` and `ready` ([checks](../queue-markdown-cli.test.mjs))

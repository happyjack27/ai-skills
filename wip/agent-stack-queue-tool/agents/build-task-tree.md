# Build deterministic agent task tree tooling

## Todo

Run and record the relevant [verification checks](../verification.md) before
retiring each task.

1. Make claim-aware writes safe under concurrent and interrupted processes
   1. Handle claim run-ID reuse, missing lock owner metadata, and interrupted recovery
   1. Verify power-loss durability, shared filesystem behavior, and supported-platform boundaries
1. Make persisted mutations safe for tasks without explicit IDs and preserve surrounding prose
   1. Verify preservation of surrounding prose and other unnamed-task mutations
1. Verify and repair MCP interoperability
   1. Exercise every operation and errors through a standard MCP client and a VS Code agent in a test project
1. Run the full complex-work acceptance fixture and have it independently verified
1. Compare actual single-agent and bounded parallel runs before enabling resource permits
   1. Evaluate [worker permits and Working Memory handoffs](../coordination-notes.md)

## Done

1. Document prototype CLI, JavaScript and MCP APIs and make them discoverable
   - [API reference and quick start](../api-reference.md)
   - [Task-tree skill routing](../../../shared/agent-stack-queue-trees/SKILL.md)
   - Verified the quick-start lifecycle on a disposable tree.
1. Fix seven reproduced persistence, concurrency, and MCP schema defects
   - [CLI acceptance and process-interruption checks](../acceptance.test.mjs)
   - [MCP operation and schema checks](../mcp-server.test.mjs)
   - [Live-owner recovery guard](../queue-store.test.mjs)
   - `node --test wip/agent-stack-queue-tool/*.test.mjs` exited 0 with no TODO tests.
1. Exercise CLI lifecycle, same-path process races and MCP operation calls
   - [CLI acceptance checks](../acceptance.test.mjs)
   - [MCP operation checks](../mcp-server.test.mjs)
1. Reject overlapping writes and claim changes for the same path
   - [Separate-process transaction guard check](../queue-store.test.mjs)
   - `node --test wip/agent-stack-queue-tool/*.test.mjs` exited 0; crash recovery remains in Todo.
1. Persist checkpoint and retirement results in Markdown
   - [CLI lifecycle and invalid-input checks](../queue-markdown-cli.test.mjs)
   - [Metadata round-trip checks](../markdown.test.mjs)
   - `node --test wip/agent-stack-queue-tool/*.test.mjs` exited 0 after the persistence changes.
1. Prototype JSON queue operations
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

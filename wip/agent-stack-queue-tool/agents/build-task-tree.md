# Build deterministic agent task tree tooling

## Todo

1. Build read-only queue functions ([context](../README.md))
   - [Parse and render the Markdown tree](markdown-adapter.md)
   - [Compute runnable tasks and parallel joins](readiness.md)
1. Join the read-only work and verify `read` and `ready` on Markdown fixtures
1. Implement `checkpoint`, `wait`, `unblock`, and `retire`
   1. Preserve result and context links and update `Todo` and `Done` together
1. Add claim-aware writes
   1. Check claim ownership and file revision before every mutation
   1. Verify recovery from conflicting and interrupted writes
1. Connect the Markdown operations to the JSON CLI
   1. Exercise claim, read, add, checkpoint, wait, unblock, retire, and release end to end
1. Expose the same operations as callable MCP tools
   1. Verify a VS Code agent can call them in a test project

## Done

1. Establish the first deterministic operation
   1. Implement [relative insertion](../queue.mjs) over a task-list snapshot
   1. Expose insertion through a [JSON CLI](../queue-cli.mjs)
   1. Verify placement and error handling with [focused tests](../queue.test.mjs)

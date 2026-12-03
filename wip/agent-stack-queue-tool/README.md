# Agent task tree tooling

Work in progress. The [Markdown instructions](../../shared/agent-stack-queue-trees/SKILL.md)
define the workflow. The [build task tree](agents/build-task-tree.md) tracks implementation. See the [verification plan](verification.md) for acceptance
checks and [coordination notes](coordination-notes.md) for design candidates.

The CLI uses Node.js 22 or newer with no package dependencies. Agents can call
it through their shell tool. Use `read` and `ready` on the live Markdown tree.
Use `add` to compute an insertion on a JSON snapshot. JSON operations support
`checkpoint`, `wait`, `unblock`, and `retire`. File mutations and claims are
backed by the queue store; `mcp-server.mjs` exposes the same operations over stdio.

```sh
node wip/agent-stack-queue-tool/queue-cli.mjs read tree.md
node wip/agent-stack-queue-tool/queue-cli.mjs read tree.md Done
node wip/agent-stack-queue-tool/queue-cli.mjs ready tree.md
node wip/agent-stack-queue-tool/queue-cli.mjs add < request.json
node wip/agent-stack-queue-tool/queue-cli.mjs checkpoint < request.json
node wip/agent-stack-queue-tool/queue-cli.mjs wait < request.json
node wip/agent-stack-queue-tool/queue-cli.mjs unblock < request.json
node wip/agent-stack-queue-tool/queue-cli.mjs retire < request.json
node wip/agent-stack-queue-tool/queue-cli.mjs claim tree.md run-id
node wip/agent-stack-queue-tool/queue-cli.mjs verify-claim tree.md run-id 0
node wip/agent-stack-queue-tool/queue-cli.mjs revision tree.md
node wip/agent-stack-queue-tool/queue-cli.mjs release tree.md run-id
node wip/agent-stack-queue-tool/mcp-server.mjs
node --test wip/agent-stack-queue-tool/*.test.mjs
```

`ready` returns the runnable task IDs, their paths, and a `run` or `verify`
action. A group with no unfinished children still needs verification before
its next sibling becomes runnable. Waits and joins are computed from the tree.

Use `<!-- id:task-a -->` to give a task a persistent ID. Existing tasks
without IDs get temporary IDs from their source position. A later serial
task can bypass waiting siblings by naming their IDs in
`<!-- independent-of:task-a,task-b -->`. Keep an empty group's mode with
`<!-- children:parallel -->` or `<!-- children:serial -->` until verification.
Mark a waiting task with `[waiting]` and the condition that will unblock it.

Example `request.json` for an empty tree:

```json
{
  "tree": { "mode": "serial", "tasks": [] },
  "anchor": null,
  "level": "sibling",
  "position": "head",
  "task": { "id": "verify-import", "label": "Verify the import" }
}
```

Use an existing task's ID as the anchor for relative insertion. Use `null`
with `sibling` and `head` or `tail` to add at the root. The caller supplies a
unique ID for the new task. The CLI prints one JSON object on stdout on success,
or an error object on stderr with a nonzero exit code on failure.

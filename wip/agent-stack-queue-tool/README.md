# Agent task tree tooling

Work in progress. The [Markdown instructions](../../shared/agent-stack-queue-trees/SKILL.md)
define the workflow. The [build task tree](agents/build-task-tree.md) tracks implementation. See the [verification plan](verification.md) for acceptance
checks and [coordination notes](coordination-notes.md) for design candidates.

The first slice exposes relative insertion as a pure function and a JSON CLI
using Node.js 22 or newer with no package dependencies. Call it through an
agent's shell tool. It takes a list snapshot and returns the updated snapshot.
Live Markdown parsing, work eligibility, checkpoints, claims, and persistence are pending.

```sh
node wip/agent-stack-queue-tool/queue-cli.mjs add < request.json
node --test wip/agent-stack-queue-tool/queue.test.mjs
```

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

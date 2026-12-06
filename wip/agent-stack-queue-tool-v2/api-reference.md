# Agent task-tree API

**Experimental: use disposable local trees only.** Power-loss durability,
shared filesystems, abandoned claims, and standard MCP-client/VS Code
interoperability remain unverified. Do not mutate valuable or shared trees.

Requires Node.js 22+. The MCP server is
`node wip/agent-stack-queue-tool-v2/mcp-server.mjs`. Register it with an MCP client
using an absolute path to the script. The CLI exposes the same operations:
`node wip/agent-stack-queue-tool-v2/queue-cli.mjs <operation> < request.json`
(omit the `tree_` prefix). Both return JSON; CLI errors go to stderr with a
nonzero exit code.

`tree_create` creates an empty tree without overwriting an existing file.
An existing file must contain `## Todo` followed by `## Done`. Root tasks use
`1.`; child lists use `1.` for serial or `-` for parallel.
The tool assigns persistent IDs to unnamed Todo tasks when opening the tree.
Opening can therefore change the file. Do not edit the file or its sidecars
outside the tool while using it.

## Named trees and index

Every tool that takes `file` also accepts `tree: "<name>"` instead (exactly
one). A name resolves to `<TASK_TREES_DIR or ./trees>/<name>.md`; names are
lowercase letters, digits, `.`, `_`, `-` (max 64). `tree_create` accepts an
optional one-line `description` (stored as `<!-- tree-description: ... -->`).
Each tree has three views: Todo, Done and Blocked. `tree_read` takes `section` `Todo`, `Done` or `Blocked`; Blocked lists the waiting tasks (with their conditions) still held in Todo, not a separate file section.
`tree_create` also accepts per-agent `instructions` (stored as
`<!-- tree-instructions:<JSON> -->`). `tree_describe` replaces the description,
`tree_instruct` replaces the instructions, and `tree_retire` marks the tree
retired without deleting its history.
`tree_list` returns each tree's `name`, `description`, `instructions`, `claimed`,
`retired`, `readyCount`, `blockedCount`, and `doneCount`.
`tree_index` writes `<root>/INDEX.md` and `<root>/docs/<name>.md` with each
tree's name, description, and agent instructions. The MCP server
also serves `trees://index` and `trees://<name>` via `resources/list` and
`resources/read`.

## Agent workflow

1. Call `tree_ids` to generate request IDs, then `tree_create` for a new file
   or `tree_open` for an existing file, with a fresh ID. Save the returned
   `run`; it is the coordinator's claim token.
   The response contains the Todo tree, its `revision`, and `ready` tasks.
2. Use `tree_read` to obtain a consistent tree and ready-task snapshot. A
   candidate with `action: "run"` needs work; `"verify"` means its children
   are finished but their results still need checking.
3. Use a fresh request ID for each add, checkpoint, wait, unblock, or complete.
   Supply the same ID and identical arguments to retry an uncertain call.
   The tool generates task IDs, serializes brief overlapping operations,
   handles revisions, and returns a compact response with `revision`, `ready`,
   and `replay`. Add also returns `id`. A different request using an existing
   request ID is rejected, including across coordinator sessions.
4. Checkpoint before yielding, and call `tree_close` to release the claim.
   Close may be retried if no other coordinator has since claimed the tree.
   Never reuse an open request ID after the session is closed.

`tree_ids` is optional if the caller already has a reliable unique-ID source.
Request IDs must be unique for the tree, not just for a single session. Save an
ID **before** sending its request: generating a new ID after a lost response
would be a new operation, not a safe retry. The agent still verifies the
outcome of external actions before retrying them.

## Tools

`file` is the tree path; use an absolute path. `run` is the token returned by
`tree_open`. All mutations require `file`, `run`, and `requestId`.

| MCP tool | Additional arguments | Purpose |
| --- | --- | --- |
| `tree_ids` | `count?` (1–100, default 1) | Return `{ids: [...]}`; no side effects. |
| `tree_create` | `file`, `requestId`, `description?`, `instructions?` | Create and open a new tree; retry with the same ID if the response is uncertain. |
| `tree_describe` | `description` | Replace a named tree's description. |
| `tree_instruct` | `instructions` | Replace the instructions given to agents working the named tree. |
| `tree_retire` | - | Mark a tree retired without deleting it or its history. |
| `tree_open` | `file`, `requestId` | Claim as the one coordinator; return run, Todo, revision and ready. Retry with the same ID if the response is uncertain. |
| `tree_read` | `file`, `run`, `section?` (`Todo`, `Done`, or `Blocked`) | Return `{tree, revision, ready}` from one locked snapshot. |
| `tree_add` | `parentId`, `label`, `before?`, `after?`, `childrenMode?`, `independentOf?`, `waitFor?` | Add a task and return its generated `id`. Use `parentId: null` for the root. |
| `tree_checkpoint` | `id`, at least one of `result`, `nextAction`, `contextLinks`, `externalAction` | Record resumable context. `contextLinks` is an array of strings. |
| `tree_wait` | `id`, `condition` | Block a task until its condition is met. |
| `tree_wait_for` | `id`, `waitFor`, `requiredState?`, `timeoutAt?`, `waitCondition?` | Wait until every named task reaches Done; optionally set a timeout and condition. |
| `tree_wait_for_add` | `id`, `waitFor` | Add dependencies without replacing existing dependencies. |
| `tree_wait_for_remove` | `id`, `waitFor` | Remove named dependencies. |
| `tree_wait_for_clear` | `id` | Remove every dependency from a task. |
| `tree_unblock` | `id` | Clear the wait after confirming the condition. |
| `tree_complete` | `id`, `result` | Record the verified result and move a ready task to Done. Waiting, unfinished, and out-of-order tasks are rejected. |
| `tree_done` | `id`, `result` | Agent-friendly alias for `tree_complete`. |
| `tree_close` | `file`, `run` | Release the coordinator claim. |
| `tree_recover` | `file`, `confirmedInactive: true` | Recover a transaction lock only after independently confirming its writer is inactive. |

`tree_add` appends by default. `before` or `after` names an existing sibling
under the selected parent; they are mutually exclusive. Parallel children
only append. `childrenMode: "serial" | "parallel"` selects the mode when
creating a child list; an existing list's mode cannot be changed here.
`independentOf` names preceding serial siblings that the new task can bypass
if they are blocked; name **every** preceding unfinished sibling that can be
passed. Other tasks remain ordered.

The `Blocked` view includes `dependencyStatus` for each `waitFor` reference:
`done` means the local or cross-tree task is in Done, `blocked` means it remains
open, and `missing` means the cross-tree target file or task is unavailable.

For example, after opening a tree, an MCP request might be:

```json
{"file":"/absolute/path/tree.md","run":"<returned run>","requestId":"<fresh ID>","parentId":null,"label":"Investigate"}
```

Send this to `tree_add`, or pipe it to `queue-cli.mjs add`. Use the returned
task ID as the `parentId` for a child or the `id` in later operations.

## Coordination and recovery

There is **one coordinator per tree**. It may delegate independent work to
agents with separate trees, then collect and verify their results before
updating the parent. `ready` does not claim tasks or prevent workers from
duplicating work; do not treat it as a shared worker queue.

Transaction locks serialize coordinator calls; a lock still held after a
short retry window produces an error. A symlink resolves to the same lock,
and hard-linked trees are rejected. A killed writer can leave a transaction
lock. Recover only after confirming the owner is inactive; recovery refuses a
live local PID and assumes the same host and PID namespace. Missing owner
metadata, a different host, or a stale recovery lock requires manual
inspection. Recovery clears a transaction lock, **not** an abandoned claim.
Do not delete claims or sidecars blindly.

The journal handles tested process interruption around a Markdown rename, not
proven power-loss durability. A process interrupted during initial file
creation can leave an incomplete file requiring inspection. If the tree was
modified outside the tool, revision/hash mismatch is an error; do not silently
overwrite it.

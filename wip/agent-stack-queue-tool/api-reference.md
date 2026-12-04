# Agent task-tree tool API

**Status: experimental.** Use only disposable local test trees. Do not use
file mutations on valuable or shared trees: power-loss durability, shared
filesystems, claim run-ID reuse, and VS Code integration remain unverified.
This tool does not launch agents, manage permits, or verify task results.
The [task-tree skill](../../shared/agent-stack-queue-trees/SKILL.md) describes
the manual workflow; the [build tree](agents/build-task-tree.md) tracks gaps.

## Find and start

- Requires Node.js 22+; no package installation. Run paths below from this
  repository root, not the consuming project's directory.
- Shell CLI: `node wip/agent-stack-queue-tool/queue-cli.mjs ...`
- MCP stdio server: `node wip/agent-stack-queue-tool/mcp-server.mjs`
- ECMAScript modules: `queue.mjs`, `readiness.mjs`, `markdown.mjs`, and
  `queue-store.mjs` in this directory.
- MCP clients discover tools by calling `tools/list`; their names are
  `queue_claim`, `queue_read`, `queue_ready`, `queue_add`, `queue_checkpoint`,
  `queue_wait`, `queue_unblock`, `queue_retire`, `queue_release`, and
  `queue_recover`. MCP does not expose separate revision or verify-claim tools.

Register the server with an MCP-capable client using its normal configuration
mechanism. For example, a VS Code-style `mcp.json` entry is:

```json
{
  "servers": {
    "agent-task-tree": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/ai-skills/wip/agent-stack-queue-tool/mcp-server.mjs"]
    }
  }
}
```

Replace the path with the actual checkout. Registration does not guarantee
that a client can use the server: standard-client and VS Code agent
interoperability have not yet been verified. No registration is performed by
these instructions.

## Data model

The file must have exactly one `## Todo` heading followed by one `## Done`
heading. Each root list is serial (`1.`); nested lists are serial (`1.`) or
parallel (`-`), with consistent markers and indentation among siblings.

```markdown
# Example

## Todo

1. Investigate <!-- id:investigate -->
   - Service A <!-- id:service-a -->
   - Service B [waiting] Access restored <!-- id:service-b -->
1. Update docs <!-- id:docs --> <!-- independent-of:investigate -->

## Done
```

Each parsed list has `{ "mode": "serial" | "parallel", "tasks": [...] }`.
Each task has `id` and `label`, and may have `waiting`, `independentOf`,
`children`, `checkpoint`, and `result`. Parser bookkeeping such as `before`,
`temporaryId`, and `explicitChildren` on tasks, and `trailing` on lists, may
also be present. New
task IDs must match `[A-Za-z0-9][A-Za-z0-9_.-]*` and be unique in Todo.
Tasks without explicit IDs receive position-based temporary IDs; use explicit
IDs for durable references. Retiring a child assigns persistent IDs to its
unnamed ancestors. Checkpoints and results are stored as JSON in Markdown
comments; links inside strings remain available through `read`.

`ready` returns candidates as `{ "id": "...", "action": "run" | "verify",
"path": ["parent-id", "..."] }`. `verify` means a group has no unfinished
children and its owner must check results; it is not automatic verification.
Serial work can pass blocked siblings only when `independentOf` names every
preceding unfinished sibling. Parallel siblings can be eligible concurrently,
subject to their own waits and children.

## Quick start: isolated CLI tree

The following example makes a new scratch directory; it does not edit an
existing project tree. Each file mutation includes the current revision, a
unique run ID and operation ID. The initial claim returns revision `0`;
subsequent mutations below each change the file and return the next revision.
In an actual workflow, read the returned revision instead of assuming it.

```sh
tree_dir=$(mktemp -d)
tree_file="$tree_dir/tree.md"
cat > "$tree_file" <<'EOF'
# Example

## Todo

1. Investigate <!-- id:investigate -->

## Done
EOF

node wip/agent-stack-queue-tool/queue-cli.mjs claim "$tree_file" run-1
node wip/agent-stack-queue-tool/queue-cli.mjs ready "$tree_file"
node wip/agent-stack-queue-tool/queue-cli.mjs checkpoint "$tree_file" <<'EOF'
{"run":"run-1","revision":0,"operationId":"checkpoint-1","id":"investigate","nextAction":"Check the findings","contextLinks":["[notes](notes.md)"]}
EOF
node wip/agent-stack-queue-tool/queue-cli.mjs retire "$tree_file" <<'EOF'
{"run":"run-1","revision":1,"operationId":"retire-1","id":"investigate","result":"[verified result](result.md)"}
EOF
node wip/agent-stack-queue-tool/queue-cli.mjs read "$tree_file" Done
node wip/agent-stack-queue-tool/queue-cli.mjs release "$tree_file" run-1
```

The example links are illustrative; create and verify result artifacts
separately. The CLI writes JSON to stdout on success and a JSON error to
stderr with a nonzero exit status on failure.

For that example, `claim` returns
`{"run":"run-1","owner":"run-1","claimed":true,"revision":0}`, `ready`
returns `{"tasks":[{"id":"investigate","action":"run","path":["investigate"]}]}`,
and the checkpoint returns `{ "text": "...full Markdown...", "revision": 1,
"replay": false }`.

## CLI signatures and results

Use `CLI` below as shorthand for
`node wip/agent-stack-queue-tool/queue-cli.mjs`.

| Signature | Success JSON |
| --- | --- |
| `CLI claim FILE RUN` | `{ "run": RUN, "owner": RUN, "claimed": true, "revision": N }` |
| `CLI read FILE [Todo\|Done]` | `{ "tree": LIST }`; defaults to Todo |
| `CLI ready FILE` | `{ "tasks": [CANDIDATE, ...] }` |
| `CLI revision FILE` | `{ "revision": N }` |
| `CLI verify-claim FILE RUN [REVISION]` | `{ "run": RUN, "revision": N }` |
| `CLI release FILE RUN` | `{ "run": RUN, "released": true }` |
| `CLI recover FILE --confirmed-inactive` | `{ "recovered": true }` |
| `CLI OP FILE < request.json` | `{ "text": MARKDOWN, "revision": N, "replay": false }` for a new file mutation |
| `CLI OP < request.json` | `{ "tree": LIST }` for snapshot add/checkpoint/wait/unblock; `{ "todo": LIST, "done": LIST }` for snapshot retire |

`OP` is `add`, `checkpoint`, `wait`, `unblock`, or `retire`. A file-mutation
replay returns `{ "text": CURRENT_MARKDOWN, "revision": CURRENT_REVISION,
"replay": true }`. A no-op can leave the revision unchanged. For example:

```json
{"error":"Stale file revision: expected 0, found 1"}
```

The error object is on stderr, not stdout. `read` and `ready` do not acquire a
claim; do not assume a read and a separate revision query are one atomic
snapshot while another writer is active.

### File-mutation JSON

All file mutations require `run` (claim owner), `revision` (nonnegative
integer expected revision), and `operationId` (nonempty string). Add the
operation-specific fields below. The same mutation request is accepted as
arguments to the corresponding MCP tool, plus `file`.

| Operation | Additional request fields |
| --- | --- |
| `add` | `anchor: string \| null`, `level: "child" \| "sibling" \| "parent"`, `position: "head" \| "next" \| "tail"`, `task: { id, label, ... }` |
| `checkpoint` | `id`, and at least one of `result`, `nextAction`, `contextLinks` (array of nonempty strings), `externalAction` |
| `wait` | `id`, `condition` (nonempty single line) |
| `unblock` | `id` |
| `retire` | `id`, `result` (nonempty string, optionally a Markdown link) |

`add` accepts optional task fields `waiting`, `independentOf`, `children`,
`result`, and `checkpoint`. `anchor: null` works only for root-level
`sibling` insertions at `head` or `tail`. `next` requires a sibling anchor;
parallel lists accept `tail` only. `retire` rejects a waiting task or a task
with unfinished children; the caller must verify the result.

For **snapshot** mutations, omit `FILE`, `run`, `revision`, and `operationId`.
Supply `tree` (a Todo list) instead, or `todo` and `done` for `retire`.
Snapshot operations return new objects and do not write Markdown.

For example, the following independent file requests assume the specified
task IDs exist and the caller has the stated current revision; they are not a
sequence. Send each to the matching command's stdin:

```json
{"run":"run-1","revision":2,"operationId":"add-1","anchor":"investigate","level":"sibling","position":"next","task":{"id":"report","label":"Write report"}}
```

```json
{"run":"run-1","revision":2,"operationId":"wait-1","id":"report","condition":"Access restored"}
```

```json
{"run":"run-1","revision":2,"operationId":"unblock-1","id":"report"}
```

To insert into a snapshot without a file or claim:

```sh
node wip/agent-stack-queue-tool/queue-cli.mjs add <<'EOF'
{"tree":{"mode":"serial","tasks":[]},"anchor":null,"level":"sibling","position":"head","task":{"id":"report","label":"Write report"}}
EOF
```

This returns
`{"tree":{"mode":"serial","tasks":[{"id":"report","label":"Write report"}]}}`.

## MCP tools and response envelopes

Each tool is called with `tools/call` and JSON `arguments`. The operation
payloads match the CLI table above:

| Tool signature | Value inside `content[0].text` |
| --- | --- |
| `queue_claim({file, run})` | `{run, owner, claimed, revision}` |
| `queue_read({file, section?})` | `LIST` directly, **not** `{tree: LIST}` |
| `queue_ready({file})` | `{tasks: [CANDIDATE, ...]}` |
| `queue_add({file, run, revision, operationId, anchor, level, position, task})` | `{text, revision, replay}` |
| `queue_checkpoint({file, run, revision, operationId, id, result?, nextAction?, contextLinks?, externalAction?})` | `{text, revision, replay}` |
| `queue_wait({file, run, revision, operationId, id, condition})` | `{text, revision, replay}` |
| `queue_unblock({file, run, revision, operationId, id})` | `{text, revision, replay}` |
| `queue_retire({file, run, revision, operationId, id, result})` | `{text, revision, replay}` |
| `queue_release({file, run})` | `{run, released}` |
| `queue_recover({file, confirmedInactive: true})` | `{recovered: true}` |

On success the server returns `isError: false` and a JSON-encoded text item.
Parse that string to obtain the value. On a tool error, `isError: true` and
the text item contains a plain error message:

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"queue_ready","arguments":{"file":"/absolute/path/to/tree.md"}}}
```

For the example tree before retirement, the JSON-RPC response is:

```json
{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"{\"tasks\":[{\"id\":\"investigate\",\"action\":\"run\",\"path\":[\"investigate\"]}]}"}],"isError":false}}
```

An example tool-error result is:

```json
{"content":[{"type":"text","text":"Tree is not claimed by run: other"}],"isError":true}
```

`queue_checkpoint` needs at least one checkpoint field even though its MCP
schema does not enforce that constraint. `queue_recover` is not a request to
kill a process: confirm the owner is inactive first.

## JavaScript exports

These are Node ECMAScript modules, not MCP tool names. List operations return
cloned trees; they do not persist changes. Errors throw, or reject for async
store functions.

| Module | Signature → result |
| --- | --- |
| `queue.mjs` | `add(todo, {anchor, level, position, task}) → todo` |
| `queue.mjs` | `checkpoint(todo, {id?, result?, nextAction?, contextLinks?, externalAction?}, id?) → todo` |
| `queue.mjs` | `wait(todo, {id, condition}) → todo`; also `wait(todo, id, condition)` |
| `queue.mjs` | `unblock(todo, {id}) → todo`; also `unblock(todo, id)` |
| `queue.mjs` | `retire(todo, done, {id, result}) → {todo, done}`; also `retire(todo, done, id, result)` |
| `readiness.mjs` | `ready(todo) → CANDIDATE[]` |
| `markdown.mjs` | `parseMarkdown(text) → {preamble, todo, done, newline}`; `renderMarkdown(document) → string` |
| `markdown.mjs` | `validateResult(value) → undefined`; `validateCheckpoint(value) → undefined` |
| `queue-store.mjs` | `await claim(file, run, options?)` or `claimTree(...) → {run, owner, claimed, revision}`; `options.force` is rejected |
| `queue-store.mjs` | `await getRevision(file) → number`; `await verifyClaim(file, run, expectedRevision?) → {run, revision}` |
| `queue-store.mjs` | `await release(file, run)` or `releaseTree(...) → {run, released}` |
| `queue-store.mjs` | `await recoverTree(file, confirmedInactive) → {recovered: true}` |
| `queue-store.mjs` | `await mutateTree(file, run, expectedRevision, operationId, mutate, operation?) → {text, revision, replay}` |

For `checkpoint`, supply the ID either in the options or as the third
argument; at least one checkpoint field is still required. `wait` also accepts
`wait(todo, {id}, condition)`, and `retire` accepts
`retire(todo, done, {id}, result)`.

For `mutateTree`, `mutate(document)` may change the parsed document in place
or return `{text: MARKDOWN}`; the rendered output must parse successfully.
Supply a stable JSON `operation` identity as the sixth argument to enable
replay. Without it, a repeated operation ID is rejected as unverifiable.

## Ownership, retries, and recovery

- Use a unique run ID for each run. Claim the tree, use the returned revision,
  and release when done. A different owner cannot mutate or release it.
- A new mutation requires the current revision. Retry an uncertain committed
  mutation with the same operation ID, same fields, and its original revision;
  an operation ID reused for different fields is rejected. Old sidecar entries
  without fingerprints cannot safely replay.
- The store resolves symlinks to the same lock and rejects hard-linked trees.
  Sidecars (`.claim`, `.queue.json`, `.queue-write-lock`, and
  `.queue-recovery-lock`) are part of the prototype state; don't edit or remove
  them during active work. A lock conflict is an error, not a queued wait.
- After independently confirming the writer is inactive, call `recover` or
  `queue_recover`. Recovery refuses a live local PID and requires the same
  host and PID namespace. Missing owner metadata, a different host, or a stale
  recovery lock needs manual inspection; don't blindly remove locks. The
  journal reconciles a process killed before or after the Markdown rename,
  but power-loss durability and distributed locking are not established.
  Recovery removes only a stale **transaction lock**; it does not release a
  run's claim. Forced claims are rejected, and an abandoned claim needs
  confirmed-inactive owner inspection rather than blind removal.
- For a stale revision, read the current tree and revision before deciding
  whether to issue a **new** operation. For external actions with uncertain
  outcomes, verify whether they occurred before retrying.

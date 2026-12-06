# Verify the task tree tool

Run the checks for each operation when it lands. Record the command, exit
status, and relevant artifact or state diff in the task's result link.
Keep a failing case in Todo with the next repair step. Use a temporary project
or test connector for integration checks.

| Area | What must pass |
| --- | --- |
| Insert and read | Cover every supported level and position, empty lists, nested serial and parallel lists, invalid requests, and preservation of existing tasks. The same input gives the same output and leaves the source untouched. |
| Markdown | Round-trip representative Todo and Done trees without losing IDs, sibling order, list modes, waits, or links. Rejected input leaves the file byte-for-byte identical. |
| Ready and join | Serial work preserves order. Explicitly independent work can pass a wait. Every parallel child must finish and its result must be checked before dependent work becomes ready. Include a nested join and a child added before the join closes. |
| Checkpoint and retire | Resume from a saved checkpoint. Reject early retirement. Preserve the result and parent path, and update Todo and Done together. Retrying a committed operation must not duplicate a task or result. |
| Concurrency and recovery | Race two processes for one tree. Only one may write. Reject a stale writer after ownership changes. Stop a writer before and after commit and recover a complete old or new tree. If resource permits are added, exercise capacity limits, cleanup, and a parent yielding its slot while children run. |
| CLI and MCP | Invoke tools from a separate process and from a test VS Code agent once the adapter is available. Verify returned status against persisted state, including errors. Both entry points use the same queue functions. |

## Implemented coverage

The checkpoint, wait, unblock, and retire functions are covered in
`queue-operations.test.mjs`. The tests verify source immutability, waiting-task
rejection, retirement of children, Done parent paths, and separate-process CLI
execution.

Claim ownership and file revisions are covered in `queue-store.test.mjs` and
`acceptance.test.mjs`. They test competing processes, stale revisions,
identical and conflicting operation-ID retries, symlink claims, hard-link
rejection, live-owner recovery refusal, and process termination before and
after the Markdown rename. Recovery requires explicit confirmation and a
verifiable dead local owner. Claim run-ID reuse, power loss, other hosts,
shared filesystems, and process termination during lock initialization or
recovery remain unverified.

`queue-markdown-cli.test.mjs` now tests checkpoint, wait, unblock, child and
parent retirement, and read-back in separate processes, including persisted
links and rejection of malformed inputs. `markdown.test.mjs` covers JSON
metadata round-trips and malformed metadata. The complete suite command below
exited 0 after these changes.

The agent-facing stdio MCP server and CLI are covered in `agent-api.test.mjs`.
The tests cover the simplified coordinator lifecycle, generated IDs, retries,
schema validation, placement, parallel joins, and concurrent calls and
processes. A standard MCP client and VS Code agent have not been tested.
The raw test CLI exercises low-level store regression cases; it is not the
agent-facing interface.

The in-memory fixture in `complex-work.test.mjs` covers part of the scenario;
`acceptance.test.mjs` now exercises persisted checkpoints, a new process after
release, a waiting branch, interruption, both results and the final join. It has
not yet been independently verified.

`parallel-comparison.test.mjs` models scheduling; it does not run agents or
measure wall time, cost, correctness of results, or a worker limit.

## Complex-work acceptance fixture

Use a parent with two parallel investigations. Let one finish and save its result.
Make the other wait for access. Queue a dependent comparison and independent
documentation work. Interrupt the independent work with a new head and restart
the runner after checkpointing. Confirm that only eligible work starts, the
parallel group stays open, and no work is duplicated. Restore access, complete
the second investigation, verify both result links, perform the comparison,
and check the final Todo and Done trees.

Have a verifier who did not perform the work check the integrated result against
the original acceptance criteria and rerun the reproducible fixture. Compare one
agent with bounded parallel execution on comparable research and integration
tasks. Track correctness, wall time, token or tool cost, and duplicate work.
Record these observations before choosing any default worker limit.

## Current coverage

Run the insertion, Markdown, readiness, and CLI checks from the repository root:

```sh
node --test wip/agent-stack-queue-tool-v2/*.test.mjs
```

The read-only CLI fixture exercises a blocked parallel branch, explicit
independent work, and a join before dependent work. Independent verification,
power-loss recovery, and a VS Code MCP integration remain outstanding.

## Fixed regression cases

`acceptance.test.mjs` races four separate claim processes and six separate
writes to one revision: one claim and one write succeed in each test. The tests
also cover fixes for previously reproduced failures:

- Retrying a committed operation with its original revision succeeds; reusing
  its ID for a different request fails.
- Retiring two children of an unnamed parent preserves one Done branch.
- A symlink cannot bypass a claim; hard-linked trees are rejected.
- A confirmed dead writer's lock can be recovered. Journaled commits reconcile
  correctly when killed before or after the Markdown rename.
- MCP schemas expose checkpoint fields and the required retirement result.

The previously failing assertions are now normal tests, not TODOs. These race
and crash-injection tests use separate processes.

## Dispatch spike

The dry-run-first dispatcher is in `dispatch.mjs` with CLI wrapper
`dispatch-cli.mjs`. It opens and closes a named or file-addressed tree to obtain
its Ready snapshot, so only `ready` candidates receive launch payloads.

| Launcher | Spike result |
| --- | --- |
| Local Copilot CLI | Proven available command: `copilot -p "<task prompt>"`. No unattended launch is enabled by default. |
| GitHub issue | A ready task can be represented by `gh issue create --title ... --body ... --assignee @copilot`. Issue/PR result mapping remains unverified. |
| GitHub Actions | `gh workflow run agent-task.yml --ref main --json` can carry `{tree, taskId}`; the repository needs an actual workflow and input contract. |
| MCP sampling | Unverified: support depends on client sampling/elicitation capabilities. |

The spike is covered by `dispatch.test.mjs`. The default CLI mode emits launch
payloads without executing them:

The `launcherRegistry` in `dispatch.mjs` now resolves `local-cli`,
`github-issue`, and `actions` implementations through `getLauncher(name)`.
Dispatch intent is persisted through task `checkpoint.externalAction`.
Recent `launching` or `dispatched` records suppress duplicate launch; failed
or older-than-30-minute records permit a re-dispatch.
Safety is dry-run by default. `--execute` requires
`<!-- task-tree-dispatch:true -->`, dispatch plans exclude `verify` candidates,
and `--concurrency <n>` caps the number of launch payloads.
`--watch [--ticks <n>] [--interval <ms>]` polls Ready snapshots in bounded
or continuous mode. `dispatch.test.mjs` verifies a bounded two-tick watch.
`dispatch-cli.mjs --all-trees [--opt-in] [--watch]` aggregates Ready tasks
from named trees and applies a global concurrency cap.

```sh
node wip/agent-stack-queue-tool-v2/dispatch-cli.mjs --file /absolute/path/tree.md
node wip/agent-stack-queue-tool-v2/dispatch-cli.mjs --tree release-2026 --launcher local-cli --execute
```

On 2026-12-04, two autonomous agents also raced for one isolated tree. Agent B
claimed revision 0, added one task at revision 1, and released; agent A was
rejected while B held the claim. The resulting tree contained only B's task.
This is one claim/write scenario, not a crash, alias, or throughput benchmark.

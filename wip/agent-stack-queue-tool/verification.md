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

Claim ownership and file revisions are covered in `queue-store.test.mjs`.
The tests verify exclusive claims, stale-owner and stale-revision rejection,
operation replay, reclaiming, and an end-to-end separate-process add mutation.

The stdio MCP server is covered in `mcp-server.test.mjs`. The fixture verifies
initialization, tool discovery, and a claimed queue operation call.

The complex interruption fixture is covered in `complex-work.test.mjs`. It
checks independent work while a parallel branch waits, result collection,
joining, and retirement.

The bounded-run comparison is covered in `parallel-comparison.test.mjs`. It
records operation count and modeled wall steps, verifies the same candidate
IDs, and rejects duplicate starts. It does not establish a default worker
limit from a real agent benchmark.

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
node --test wip/agent-stack-queue-tool/*.test.mjs
```

The read-only CLI fixture exercises a blocked parallel branch, explicit
independent work, and a join before dependent work. Claim recovery, retirement,
the complex fixture, and MCP have executable checks.

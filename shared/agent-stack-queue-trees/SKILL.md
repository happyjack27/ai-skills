---
name: agent-stack-queue-trees
description: 'Use for per-agent Markdown Todo/Done trees across interruptions, blockers, resumptions, and parallel subtasks; find the experimental queue-cli.mjs, mcp-server.mjs, and tree_* task-tree tools.'
---

# Agent stack-queue trees

Version 1.1.0

## Purpose

Use lightweight Markdown trees to keep complex work coherent through
interruptions, waits, and delegation. Keep the active tree with the agent's
working state; link to durable Working Memory or project notes for detailed
context and results.

## Scope

Use this as the canonical procedure for work ordering and handoffs. Keep the
live trees with the work and durable knowledge in Working Memory or project
notes. The operations below describe manual Markdown edits.

For the optional Node.js CLI and MCP prototype, including `tree_*` tools,
request/response formats, setup, and recovery, read the
[task-tree tool reference](../../wip/agent-stack-queue-tool/api-reference.md).
It is experimental: do not use file mutations on valuable or shared trees
until its outstanding safety checks pass. Use the manual workflow otherwise.

## When to Use

- Organizing multi-step work that may span interruptions or sessions.
- Tracking actionable blockers and external waits without losing independent
  runnable work.
- Delegating independent subtasks to subagents and reconciling their results.

## Routing Boundaries

**Use this skill instead of nearby skills when:** defining or following an
agent's stack-queue work tree.

**Do not use this skill when:** the task is a simple one-step request that needs
no persistent breakdown, or when a system already provides an authoritative
task scheduler.

**Pair with:** the `ai-memory` skill when storing durable checkpoints or
retrieving project context from ai-memory.

## Find, claim, and read the tree

- `claim(tree, run)` — Look for a matching project/task tree first. In AI
  Memory, look under `working/agents/`. Create one file per distinct piece of
  work, named for the project/task. Claim it before editing. If runs can
  overlap, acquire the claim atomically and record the run ID and claim time.
  If no atomic claim is available, have a coordinator assign one writer at a
  time. Leave a claimed tree to its owner and clear a stale claim only after
  confirming that the owning run is inactive.
- Give each independent delegated subtask a separate task-specific tree and
  link to it from the parent's task. Each agent edits only its assigned tree.
  The parent reads the delegated results and updates its own tree.
- `read(tree)` — Read `Todo` first. Consult the relevant `Done` branch when
  earlier results matter. Put shared links on the parent and task-specific
  links on the task. Link to project context, Working Memory, relevant skill
  instructions, durable checkpoints, or findings as needed.

## Choose runnable work

- Use `1.` for serial siblings. Write every serial item as `1.` so insertions
  need no renumbering. Use `-` for parallel siblings. Keep one list type per
  sibling group, start each root list with `1.`, and read each nested list
  independently.
- `ready(tree)` — In a serial list, start with the first runnable branch.
  Do any required setup, work its children, and verify its outcome before
  advancing to the next sibling. Skip waiting work and anything that depends
  on it. Record which work may proceed independently if that is unclear.
- In a parallel list, start independent siblings as capacity allows. The
  parent joins the group by collecting and checking every child's result
  before retiring it. Carry unfinished follow-up into `Todo`. Put comparison
  or other work that needs the joined results in the next numbered item.
- When updating an older tree, convert serial bullets to `1.`. For an
  existing `[parallel]` group, keep its immediate children as bullets and remove
  the marker. Preserve the task order, waits, and links.

## Add work

Use `add(level, position)` relative to the running task. Choose which list
owns the work, then choose the position within that list.

| Level | List to edit |
| --- | --- |
| `child` | The running task's children. Use for work needed to finish that task. |
| `sibling` | The list containing the running task. |
| `parent` | The list containing the running task's parent. Available below the root level. |

| Position | Rule for a serial list |
| --- | --- |
| `head` | Insert first. If this interrupts active work, checkpoint before switching. |
| `next` | Use with `sibling`. Insert immediately after the running task and its subtree, even if waiting items appear above it. |
| `tail` | Append after the existing items in the chosen list. |

Start a new child list as serial unless its children are independent and
intended to run in parallel. For a parallel list, use `tail` to add a bullet.
It can start when capacity opens and leaves running siblings in place.

`add(child, head)` puts a step inside the current task. `add(sibling, next)`
puts a separate task after the current task finishes, ahead of the backlog.

## Checkpoint, wait, and retire

- `checkpoint(task)` — At a safe stopping point, record the last verified
  result, next action, and any external action whose outcome needs checking.
  Save or link the work needed to resume. If a run stopped during an
  external action, check whether it succeeded before retrying.
- If you can act on a blocker, add the concrete next action under the task.
  `wait(task, condition)` leaves the item in `Todo` with a `[waiting]` marker
  and the condition that will make it runnable. `unblock(task)` clears the
  marker after confirming that condition.
- `retire(task, result)` — Verify the outcome and confirm all children are
  done. Move the task to `Done` in one file update, keeping its parent path
  and list type. Add a concise outcome or result link. Update an existing
  `Done` branch in place. A parent still in `Todo` remains open.
- `release(tree, run)` — Continue while work is runnable and the run can
  proceed. When yielding with work in progress, checkpoint the next action.
  Release the claim when yielding or finishing. Leave waiting work in place.

## Example

```markdown
# Integration failure

## Todo

1. Diagnose integration failure ([context](integration-notes.md)) <!-- id:diagnose -->
   1. Gather investigations
      - [Investigate service B](service-b.md) [waiting] Resume when access returns.
   1. Compare findings and verify the shared failure point
1. Review unrelated documentation <!-- id:docs --> <!-- independent-of:diagnose -->
   1. Check examples

## Done

1. Diagnose integration failure
   1. Gather investigations
      - Investigate service A ([result](service-a-findings.md))
```

While service B is waiting, review the unrelated documentation. Keep the
investigation group open until both results are checked. Then compare them
and verify the diagnosis before retiring it.

## Quality Standards

- Keep labels short, actionable, and specific enough to resume.
- Put blockers and next steps in the tree. Link to detailed notes.
- Recheck waiting work when there is evidence that the condition may have
  changed.

---
name: agent-stack-queue-trees
description: 'Use when agents need to organize complex work across interruptions, blockers, resumptions, or delegated parallel subtasks using per-agent Markdown Todo/Done trees.'
---

# Agent stack-queue trees

## Purpose

Use lightweight Markdown trees to keep complex work coherent through
interruptions, waits, and delegation. Keep the active tree with the agent's
working state; link to durable Working Memory or project notes for detailed
context and results.

## Scope

This skill defines work ordering and handoff behavior, not a scheduler or a
replacement for durable project/task memory. Each agent's root list is serial
by default. Use explicit parallel groups only for independent work.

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

## Workflow

1. **Find the matching task tree first.** When using ai-memory, inspect
   `working/agents/` for a tree matching the project/task. Reuse it only if it
   is unclaimed by another active run. Name tree files for the project/task,
   not for the agent or transient run. If no matching tree exists, create one.
   Never have multiple agents edit the same tree file. For distinct delegated
   subtasks, create a separate task-specific tree for each subagent and link it
   from the parent's tree. If the matching tree is already claimed, do not edit
   it; coordinate with its owner or wait for it to be released.
2. **Read `Todo` first.** Each agent file has `Todo` and `Done` sections with
   nested unordered lists. Start with the first runnable item. Do its children
   from top to bottom before moving to its next sibling. Nest as deeply as the
   work requires.
3. **Order work by insertion.** Insert urgent work before the item it should
   interrupt, switching at a safe checkpoint. Append deferred work after
   existing siblings. Position expresses preemption/queue order; do not add
   numeric priority fields by default.
4. **Represent blockers.** If the blocker is actionable, add its concrete next
   action under the task and work it. If an outside event or input is required,
   mark the item `[waiting]`, state what will unblock it, skip it and dependent
   work, and continue with independent runnable items. Before yielding, record
   the last verified result and next action. Check whether an interrupted
   external action succeeded before retrying it.
5. **Use parallel groups selectively.** Mark a group `[parallel]` only when its
   immediate children are independent. Put comparison and reconciliation after
   the group as serial steps. Give each subagent its own tree file; each agent
   updates only its own file. The parent collects and checks child results,
   records useful result links, carries forward unfinished work, and only then
   closes the group. Keep the overall parent task open until dependent
   comparison/reconciliation is verified.
6. **Prevent overlapping edits.** Before editing a matching tree, claim it for
   the run. When runs could overlap, the claim must be acquired atomically;
   record the run ID and claim time, then release the claim when yielding or
   finishing. Clear an old claim only after confirming its run is inactive. If
   no atomic claim mechanism is available, have a coordinator assign one owner
   serially; never rely on separate read-then-write checks or let concurrent
   agents share the file.
7. **Record completion.** Move completed items from `Todo` to `Done` in one
   file update, preserving parent paths. Keep parents in `Todo` until children
   and the parent's outcome are verified. Update an existing `Done` branch
   rather than duplicating it. Keep `Done` concise and read it only when prior
   results matter.
8. **Continue or yield deliberately.** Continue while runnable work remains
   and the run can proceed. If it must stop, checkpoint the next action before
   yielding. Yield when no runnable work remains; do not discard waiting work.

## Example

```markdown
# Agent: example-agent

## Todo

- Diagnose integration failure
  - Gather independent investigations [parallel]
    - Investigate service A (`agent-service-a.md`)
    - Investigate service B (`agent-service-b.md`) [waiting] Resume when access returns.
  - Compare findings and identify the cause
    - Verify the shared failure point
- Review unrelated documentation
  - Check examples

## Done

- Diagnose integration failure
  - Gather independent investigations [parallel]
    - Investigate service A (findings: `service-a-findings.md`)
```

In this example, continue the unrelated documentation task while service B is
waiting. Close the parallel group only after both child results are collected
and checked; then perform the serial comparison. Keep the diagnosis in `Todo`
until the comparison is verified.

## Quality Standards

- Keep labels short, actionable, and specific enough to resume.
- Put blockers and next steps in the tree, not only in prose elsewhere.
- Link to detailed context rather than copying long notes into the tree.
- Keep each agent responsible for updating only its own tree.
- Preserve waiting work; do not mark it complete or repeatedly retry it without
  evidence that it is runnable.
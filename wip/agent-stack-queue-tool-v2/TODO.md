# v2 feature TODO

v2 starts as a copy of `../agent-stack-queue-tool` (v1 stays untouched).
Features are listed in priority order.

## 1. Multiple named task trees + agent-facing relay docs

- [x] **Named trees.** Support many trees, addressed by name instead of
  absolute file path (e.g. `tree: "release-2026"`). Open question: a
  registry/index file (`trees.json`) vs. a directory convention
  (`<root>/<name>.md`). Keep `file` as an escape hatch.
- [x] **Tree listing.** `tree_list` returns each tree's `name`,
  `description`, claim state, and ready-task count. Names/descriptions live
  in tree front matter or the registry.
- [x] **Named-tree metadata relay.** Expose names, descriptions, and
  per-tree agent instructions through MCP resources and generated Markdown
  (`INDEX.md`, one doc per tree). Coordinate through ordinary tree operations,
  not a separate coordination script.
- [x** **Tree management operations.** Add `tree_describe`, `tree_instruct`,
  `tree_retire`, name/description/instructions updates, listing, and safe
  retirement without deleting history.
- [x] Tests for naming collisions, listing, metadata updates, retirement,
  and cross-tree references.

## 2. Proactive dispatch: the tool starts agents

Today a human (or an agent) must pick up ready work. Goal: when a task becomes
ready, the tool launches an agent for it. Must work in VS Code **and** in the
Copilot cloud.

Options to evaluate:

| Option | Where it works | Notes |
| --- | --- | --- |
| Dispatcher process (`tree-dispatch watch`) polling `ready` and spawning a CLI agent (e.g. `copilot -p`) | Local / VS Code terminal, CI | Simplest; needs a long-running process; claim token prevents duplicates. |
| GitHub issue per ready task, assigned to Copilot | Cloud (Copilot coding agent) | Uses `gh`/REST/MCP `issue_write` assign; results come back as PRs; map issue ↔ task ID. |
| GitHub Actions workflow (schedule / `workflow_dispatch` / on push of tree file) that runs the dispatcher | Cloud | Gives an event-driven trigger without a local process; needs secrets/permissions review. |
| Copilot automations (`create_automation`, triggers on events/schedule/API) | Cloud | Native scheduling; evaluate whether an automation can call tree tools. |
| VS Code extension (see #4) using chat participant / `vscode.lm` / agent mode commands to open a chat with the task prompt | VS Code | Needs the extension; no cloud. |
| MCP sampling / elicitation from the server | MCP clients that support it | Client support unverified. |

- [x] Spike each option; record what actually works in `verification.md`.
- [x] Pick a pluggable `launcher` interface (`local-cli`, `github-issue`,
  `actions`) so one dispatcher drives both environments.
- [x] Idempotent launch: a task is dispatched once (record `dispatch` in the
  checkpoint); handle abandoned/crashed agents (claim timeout, re-dispatch).
- [x] Safety: concurrency cap, per-tree opt-in, dry-run mode, no dispatch of
  tasks with unmet waits.
- [x] Supervised loop: poll Ready tasks, plan launch payloads and optionally
  execute with dispatch checkpoints and bounded watch ticks.
- [x] Central Ready queue: aggregate Ready tasks across named trees,
  apply a global concurrency cap and watch all trees with `--all-trees`.

## 3. Dependency graph and dynamic waits

Add named, dynamically-created dependencies between tasks across one tree or
between trees. A dependency changes readiness, not the task's stored order:
when every named dependency is complete, the task becomes ready; unmet
dependencies keep it waiting/blocked. A published wait condition uses the
same mechanism as a dependency handoff and can carry a stable result link.

- [x] Define the dependency shape: named task IDs, cross-tree references,
  required state, optional timeout/condition, and cycle detection.
- [x] Add operations: `tree_wait_for`, `tree_wait_for_add`,
  `tree_wait_for_remove`, `tree_wait_for_clear`, and cycle detection.
- [x] Keep `tree_read.ready` as the executable set and expose a separate
  blocked view with dependency names and progress.
- [x] Support dynamic graphs: add dependencies after task creation, remove or
  replace them safely, and reject cycles and unknown dependencies.
- [x] Add handoff metadata to dependencies: publisher, result link, context
  links, verification state, and last checked revision.
- [x] Test serial/parallel joins, cross-tree handoffs, multiple waits,
  replay, cycles, stale links, and crashed agents.

Likely implementation:

| Choice | Recommendation |
| --- | --- |
| Storage | Metadata sidecars on task lines, reusing `[waiting]` and `checkpoint` conventions first |
| Ready rule | AND dependencies: all referenced tasks must be Done; named blockers appear in Ready/Blocked output |
| Pub/sub | Start with explicit `dependency-complete` wake-up events; add polling later |
| Graph changes | Immutable dependency revisions plus idempotent request IDs |
| Cross-tree links | `tree:<name>#<task-id>`, with the referenced tree as the source of truth |
| External waits | Keep existing `wait(condition)` for non-task conditions; add task dependencies for graph edges |

## 4. Official VS Code extension (sold on the Marketplace)

- [ ] Decide product shape: wraps the MCP server (registered via
  `mcpServerDefinitionProviders`) plus tree view, status bar, and commands.
- [ ] Tree explorer view: named trees, Todo/Done, ready/blocked state.
- [ ] Commands: create/open tree, add task, dispatch ready task to Copilot chat.
- [ ] Packaging with `vsce`, publisher account, icon/README/changelog.
- [ ] Monetization: license-key or Marketplace paid-extension model (VS Code
  Marketplace has no built-in payments, so a license check/service is needed);
  pricing, EULA, telemetry/privacy policy.
- [ ] Prerequisites: stabilize v1 gaps first (durability, shared filesystems,
  abandoned claims, MCP-client interoperability).

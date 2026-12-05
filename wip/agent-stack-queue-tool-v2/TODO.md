# v2 feature TODO

v2 starts as a copy of `../agent-stack-queue-tool` (v1 stays untouched).
Features are listed in priority order.

## 1. Multiple named task trees + agent-facing relay docs

- [ ] **Named trees.** Support many trees, addressed by name instead of
  absolute file path (e.g. `tree: "release-2026"`). Open question: a
  registry/index file (`trees.json`) vs. a directory convention
  (`<root>/<name>.md`). Keep `file` as an escape hatch.
- [ ] **Tree listing.** `tree_list` returns each tree's `name`,
  `description`, claim state, and ready-task count. Names/descriptions live
  in tree front matter or the registry.
- [ ] **Relay of task trees to agents.** Expose names and descriptions
  directly as MCP resources/prompts, plus generated Markdown files
  (`trees/INDEX.md`, one doc per tree) so agents without MCP can read them.
- [ ] **Cooperation instructions.** Generated docs include the instructions
  to give agents: how to look up a tree, claim/open it, request work from
  another tree (add a task to *its* tree with a `contextLinks` back-reference),
  checkpoint, and hand off. Define the cross-tree "request work" convention
  (target tree, requester, result link).
- [ ] Tests for naming collisions, rename, listing, cross-tree requests.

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
| VS Code extension (see #3) using chat participant / `vscode.lm` / agent mode commands to open a chat with the task prompt | VS Code | Needs the extension; no cloud. |
| MCP sampling / elicitation from the server | MCP clients that support it | Client support unverified. |

- [ ] Spike each option; record what actually works in `verification.md`.
- [ ] Pick a pluggable `launcher` interface (`local-cli`, `github-issue`,
  `actions`) so one dispatcher drives both environments.
- [ ] Idempotent launch: a task is dispatched once (record `dispatch` in the
  checkpoint); handle abandoned/crashed agents (claim timeout, re-dispatch).
- [ ] Safety: concurrency cap, per-tree opt-in, dry-run mode, no dispatch of
  tasks with unmet waits.

## 3. Official VS Code extension (sold on the Marketplace)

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

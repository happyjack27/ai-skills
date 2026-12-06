# Agent Task Trees for VS Code

This prototype adds an explorer for Markdown task trees.

## Commands

- Create a named tree
- Open a named tree
- Add a root task
- Refresh the explorer
- Show a dry-run Ready dispatch plan

## Tree location

Set `TASK_TREES_DIR` or use `<workspace>/trees`. Named tree files use
`<name>.md`.

## Dispatch safety

Dispatch remains dry-run through the command. Executing a launch requires the
`<!-- task-tree-dispatch:true -->` marker and the separate `dispatch-cli.mjs`
`--execute` mode.

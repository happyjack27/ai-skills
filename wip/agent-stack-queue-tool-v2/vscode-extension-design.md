# VS Code extension shape

The extension wraps the existing Node.js MCP server and CLI. It does not add a
second task-tree implementation.

## Host integration

- Register the `mcp-server.mjs` process in the VS Code MCP configuration
  supplied by the extension.
- Keep the CLI available for tree explorer refresh and commands.
- Use named trees as the primary address. Fall back to `file` for legacy trees.
- Use the existing claim/run/request-ID protocol for every mutation.

## Explorer

- Resource: named trees.
- Sections: Ready, Blocked, Done.
- Ready items show the task label and ID.
- Blocked items show the wait condition or dependency names.
- Done items show the verified result.

## Commands

- `Agent Task Trees: Create`
- `Agent Task Trees: Open`
- `Agent Task Trees: Refresh`
- `Agent Task Trees: Add Task`
- `Agent Task Trees: Dispatch Ready`
- `Agent Task Trees: Describe`
- `Agent Task Trees: Set Agent Instructions`
- `Agent Task Trees: Retire`

## Dispatch safety

Dispatch Ready is dry-run first and calls `dispatch-cli.mjs --execute` only
after the tree contains `<!-- task-tree-dispatch:true -->`. The extension also
shows the launch payload and does not dispatch `verify` or blocked tasks.

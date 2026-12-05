# Agent task tree tooling (v2)

Experimental Node.js 22+ CLI and MCP server for Markdown task trees.
The [agent API](api-reference.md) describes the workflow and tools;
the [skill](../../shared/agent-stack-queue-trees/SKILL.md) explains the
work-ordering model.

**Use disposable local trees only.** Power-loss durability, shared filesystems,
abandoned claims, and interoperability with a standard MCP client or VS Code
agent are not established. The tool does not launch agents or verify results.
v2 is a copy of `../agent-stack-queue-tool`; planned features are in [TODO.md](TODO.md).

```sh
node wip/agent-stack-queue-tool-v2/mcp-server.mjs
node --test wip/agent-stack-queue-tool-v2/*.test.mjs
```

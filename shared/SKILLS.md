# Shared Skills

| Skill | Use when | Do not choose for |
|---|---|---|
| [`ai-memory`](ai-memory/SKILL.md) | Retrieving persistent knowledge, recording discoveries, checkpointing or resuming work using AI-Memory | Replacing domain-specific procedures, storing secrets, or searching chat history alone |
| [`agent-stack-queue-trees`](agent-stack-queue-trees/SKILL.md) | Organizing complex agent work using Markdown Todo/Done trees; finding the experimental task-tree CLI and `queue_*` MCP tools | One-step tasks that need no persistent breakdown, or systems with an authoritative task scheduler |
| [`ssh-servers`](ssh-servers/SKILL.md) | Read-only SSH checks on City web servers (dpwweb1, mpw, webapps, dpwapps) using a dedicated key in ssh-agent | Any server write, restart, or config change; password-based login; local code or database work |

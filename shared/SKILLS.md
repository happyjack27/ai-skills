# Shared Skills

| Skill | Use when | Do not choose for |
|---|---|---|
| [`ai-memory`](ai-memory/SKILL.md) | Retrieving persistent knowledge, recording discoveries, checkpointing or resuming work using AI-Memory | Replacing domain-specific procedures, storing secrets, or searching chat history alone |
| [`agent-stack-queue-trees`](agent-stack-queue-trees/SKILL.md) | Organizing complex agent work through interruptions, blockers, resumptions, and delegated parallel subtasks using Markdown Todo/Done trees | One-step tasks that need no persistent breakdown, or systems with an authoritative task scheduler |
| [`powershell`](powershell/SKILL.md) | Writing and reviewing Windows PowerShell commands without parser, pipeline, array-shape, or JSON serialization mistakes | Domain-specific deployment, API, database, mail, or server procedures that belong to another skill |
| [`ssh-servers`](ssh-servers/SKILL.md) | Read-only SSH checks on City web servers (dpwweb1, mpw, webapps, dpwapps) using a dedicated key in ssh-agent | Any server write, restart, or config change; password-based login; local code or database work |
| [`tomcat-server-config`](tomcat-server-config/SKILL.md) | Apache Tomcat `server.xml` and `context.xml` configuration, JNDI/JDBC resources, JVM routes, clusters, ports, and WAR deployment across localhost and webapp01/02 | Apache httpd or reverse-proxy configuration, application source changes, live-server writes without approval |
| [`web-log-security-review`](web-log-security-review/SKILL.md) | Reviewing exported Apache, reverse-proxy, and Tomcat access/error logs for suspicious URLs, sensitive-file probes, status bursts, and source-IP patterns on Windows | Live server access or writes; database, application-code, or host-forensic work |

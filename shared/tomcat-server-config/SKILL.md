---
name: tomcat-server-config
description: 'Use for Apache Tomcat configuration and WAR deployment on the Eclipse localhost Tomcat or City web servers webapp01 and webapp02, including server.xml and context.xml, JNDI/JDBC resources, JVM routes, clusters, instance ports, copied staging or production configs, and explicit server stop/start procedures.'
---

# Tomcat Server Configuration

## Purpose

Configure, compare, and deploy Apache Tomcat applications without mixing the local
development Tomcat formats with the webapp01 and webapp02 server formats.

## Scope

Included:

- `server.xml` and `context.xml`
- JNDI/JDBC `Resource` and `ResourceLink` entries
- JVM routes, cluster membership, receivers, senders, connectors, and ports
- WAR deployment and instance-specific configuration
- Localhost Tomcat and webapp01/webapp02 Tomcat instances

Out of scope:

- Apache httpd or reverse-proxy configuration: use `ssh-servers` for live host inspection
- SQL Server migration routing or cutover: use `migration-operations`
- KWATControl UI metadata: use `kwatcontrol-ui-config`
- Editing live servers without the user's explicit approval

## When to Use

- Updating or reviewing a Tomcat `server.xml` or `context.xml`
- Adding or changing JNDI/JDBC resources
- Adding or updating a Tomcat JVM route or cluster setting
- Comparing local or server instance configuration
- Preparing a WAR deployment for staging, mint, or ITMD Tomcat instances
- Working on webapp01 or webapp02, including `stagingapps`, `mintapps`, or `itmdapps`
- Updating the Tomcat instance in the Eclipse `Servers` workspace

## Routing Boundaries

**Use this skill instead of nearby skills when:**

- The task is primarily Tomcat configuration or deployment.
- The target is the local Eclipse Tomcat or a webapp01/02 Tomcat instance.

**Do not use this skill when:**

- The task only changes a web application in source code or a WAR's application logic.
- The task only inspects a live Apache httpd host; use `ssh-servers`.
- The task changes migration database routing; use `migration-operations`.
- The task changes KWATControl metadata; use `kwatcontrol-ui-config`.

**Pair with:**

- `ssh-servers` for bounded read-only inspection of live web hosts.
- `migration-operations` when database routing or migration cutover depends on JNDI names.
- `kwatcontrol-ui-config` when a Tomcat JNDI resource serves a KWAT application.
- `docs-sites` when a Tomcat viewer app is one of the documentation sites.

## Inputs Expected

| Input | Description |
|---|---|
| Target process | Eclipse localhost Tomcat or webapp01/02 instance |
| Instance | `stagingapps`, `mintapps`, `itmdapps`, or another named Tomcat instance |
| Files | Exact `server.xml`, `context.xml`, or WAR paths |
| Requested change | Resource, route, port, cluster, or deployment update |

## Outputs Produced

- An exact, scoped configuration change
- A before/after diff
- XML validation results
- A deployment or rollback checklist
- A list of remaining server-owner actions

## Workflow

1. Identify the target process before reading or copying files:
   - Eclipse localhost uses the `Servers\ServerLibrary at localhost-config` files.
   - webapp01 and webapp02 use instance folders such as `stagingapps`, `mintapps`, and `itmdapps`.
   - Do not assume one format or instance applies to another.
2. Read the exact target files and the current repository or server baseline.
3. Preserve the target file's line endings, indentation, attribute order, comments, and existing entries.
4. Make only the requested change. Do not copy a configuration between processes merely because a server or folder name is similar.
5. Treat credentials as secrets. Never print passwords or copy them into chat, memory, or skill files.
6. Before XML edits, stop the affected server and preserve a backup or get the latest target version when the target repository/workspace requires it.
   - For webapp01/02 Tomcat updates, tell the user to stop the affected server, copy
     the prepared `server.xml` and `context.xml` files into the live Tomcat instance,
     and start the server. The assistant must not perform this deployment step.
   - Deploy webapp01 and webapp02 one at a time for zero-downtime rolling
     deployment: stop, copy, and start webapp01; verify it is healthy and serving
     traffic; only then repeat for webapp02.
7. Validate both changed XML files by parsing them as XML.
8. Compare the diff and confirm that no unrelated values changed.
9. Restart only after explicit approval, then verify the process and application endpoint.

The staging configs under `C:\wars\tomcat config\webapp01` and
`C:\wars\tomcat config\webapp02` are deployment/source copies. Copying or
comparing those files does not itself update a live Tomcat process.

## Quality Standards

- Never alter a live server or local installed configuration unless the user explicitly requests the change.
- Preserve existing entries; insert or replace only the approved scope.
- Keep each target's process-specific values. For example, webapp cluster routes and ports differ by instance.
- Verify XML syntax and byte-level formatting.
- Never infer a missing webapp01/02 baseline from a different instance.
- Separate source/config preparation from live deployment and behavioral verification.

## Common Mistakes

- Applying localhost Eclipse formatting to webapp01 or webapp02.
- Changing a copied staging file and assuming the live instance changed.
- Changing only `jvmRoute` while overlooking instance-specific ports or cluster values.
- Rewriting line endings or reordering resource entries.
- Printing or committing JNDI passwords.
- Restarting or deploying before receiving approval.

## Validation Checklist

- [ ] Target process and instance are identified.
- [ ] Correct source baseline is confirmed.
- [ ] Target line endings and indentation are preserved.
- [ ] Matching JNDI names and resource links are consistent.
- [ ] Both XML files parse successfully.
- [ ] Diff contains only the approved change.
- [ ] Live deployment is not claimed until the process and endpoint are verified.

## Resources

- [Server and context file formats](references/server-context-format.md): open for
  localhost `server.xml`/`context.xml` formatting, JNDI/JDBC attributes, line
  endings, and the stop/get-latest/edit/start checklist.

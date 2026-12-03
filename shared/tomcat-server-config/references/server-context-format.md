# Tomcat server and context file formatting (Servers project)

## Webapp01 and webapp02 staging format

The files in `C:\wars\tomcat config\<host>\stagingapps` are a separate Tomcat
format from the Eclipse `Servers` project. Do not apply localhost attribute
order, line ending, or resource insertion rules to these files.

For the staging baseline observed on 2026-11-18:

| Property | `server.xml` | `context.xml` |
|---|---|---|
| Source | `C:\wars\tomcat config\webapp01\stagingapps` | same staging folder |
| Encoding declaration | `<?xml version="1.0" encoding="UTF-8"?>` | same |
| Line endings | CRLF | LF |
| Indentation | Tabs | Tabs |
| BOM | None | None |
| Trailing whitespace | Preserve existing; one-line resources contain historical extra alignment spaces | none after the lines currently observed |
| Server root | `<Server port="8205" shutdown="SHUTDOWN">` | not applicable |
| Context root | not applicable | `<Context distributable="true" className="org.apache.catalina.ha.context.ReplicatedContext">` |
| Data-source resources | 161 SQL/JDBC resources plus one Tomcat user database resource | none; resources are links |
| Resource links | none | 163 ResourceLink lines |

### staging server.xml

- Begin with the listener list, then `GlobalNamingResources`.
- Preserve the `UserDatabase` resource before the JDBC resources.
- Keep each JDBC `Resource` on one physical line.
- The observed staging attribute order is:
  `auth`, `type`, `logAbandoned`, `removeAbandonedOnBorrow`,
  `removeAbandonedOnMaintenance`, `maxWaitMillis`, `driverClassName`,
  `validationQuery`, `validationQueryTimeout`, `name`, `url`, `username`,
  `password`.
- Fixed values:
  - `auth="Container"`
  - `type="javax.sql.DataSource"`
  - `logAbandoned="true"`
  - `removeAbandonedOnBorrow="true"`
  - `removeAbandonedOnMaintenance="true"`
  - `maxWaitMillis="-1"`
  - `driverClassName="com.microsoft.sqlserver.jdbc.SQLServerDriver"`
  - `validationQuery="SELECT 1"`
  - `validationQueryTimeout="10"`
- The resource names use `jdbc/api<DatabaseOrApplication>`.
- Do not normalize the historical extra tabs/spaces between `name` and `url`.
  Preserve each existing resource line except for the explicitly approved fields.
- Never copy or print real passwords.

The observed staging instance has:

- HTTPS APR connector on port `643`
- AJP connector on port `8209`
- shutdown port `8205`
- `jvmRoute="stagingwebapp01"` on webapp01
- `jvmRoute="stagingwebapp02"` on webapp02
- multicast address `228.0.2.4`
- multicast port `45764`
- receiver port `5200`

Keep all instance-specific values in the target copy. Changing a host copy
from webapp01 to webapp02 requires at least a review of the JVM route and cluster
identity; it does not prove that all copied values are equivalent.

### staging context.xml

- Keep the `ReplicatedContext` root and `DeltaManager` lines unchanged unless
  the requested update explicitly targets session replication.
- One tab indents each top-level child.
- Keep each `WatchedResource` and `ResourceLink` on one physical line.
- Preserve `type="javax.sql.DataSource"`.
- `global` and `name` must be identical and use `jdbc/...`.
- Preserve the existing entry order; the staged file is not a fully normalized
  alphabetical list, as it contains legacy and application-specific sections.
  Insert a new resource beside the closest matching existing entry only after
  comparing it with the live baseline.
- The context file has LF line endings. Do not convert it to CRLF.

### Staged JNDI routing verified 2026-11-18

| JNDI | Database | Staged server | Login | Password source |
|---|---|---|---|---|
| `jdbc/apiAccelaIntegration` | `AccelaIntegration` | `sql-dpw3.ad.milwaukee.gov` | `apiAccelaIntegration` | Copy the approved localhost resource value |
| `jdbc/apiDatabaseMigration` | `DatabaseMigration` | `sql-treas.ad.milwaukee.gov` | `apiDatabaseMigration` | Copy the approved localhost resource value |
| `jdbc/apiDirectConnectMKE` | `DirectConnectMKE` | `sql-stg.ad.milwaukee.gov` | `apiDirectConnectMKE` | Staging shared credential `sqlstg` |

For these entries:

- Add matching `Resource` lines to the webapp01 and webapp02 staging
  `server.xml` files.
- Add matching `ResourceLink` lines to both staging `context.xml` files.
- Keep the entries in the same alphabetical/JNDI position used by the localhost
  `Servers` project.
- AccelaIntegration and DatabaseMigration connection tests passed on 2026-11-18.
- DirectConnectMKE is staged for SQL-STG, but SQL-STG did not contain the
  `DirectConnectMKE` database or `apiDirectConnectMKE` login on that date.
  Create them and grant the standard database roles before runtime testing.

### Preparation and deployment rules

- First copy or inspect the correct host and instance folder:
  `webapp01/stagingapps`, `webapp02/stagingapps`, and similarly named folders
  for mintapps or itmdapps.
- Configuring or copying the files under `C:\wars\tomcat config` is not a live
  server deployment.
- Stop the affected Tomcat instance before replacing live `server.xml` or
  `context.xml`, unless the site's documented procedure says otherwise.
- Deployment owner rule: tell the user to stop the affected Tomcat server,
  copy both prepared files into the live Tomcat instance, and start the server.
  Do not claim deployment is complete until the user reports/observes the server
  running and the application endpoints pass verification.
- Rollout rule for webapp01/02: deploy and restart webapp01 first. Verify its
  application endpoints and health before starting work on webapp02. Deploy
  webapp02 only after webapp01 is healthy, preserving service availability during
  the rollout.
- Preserve backups or source copies.
- Parse both changed XML files with an XML parser.
- Diff the target copy and verify that only approved values differ.
- Deploy/restart/live verification require explicit user approval and an
  observable application check.

Use this before editing local or staged Tomcat config files, so that edits keep
the existing whitespace, line endings, and tag order. Record and preserve the format exactly.
Never print or copy credential values from these files into chat or notes.

Files covered:

- `C:\Users\kbaas\eclipse-workspace\Servers\ServerLibrary at localhost-config\server.xml`
- `C:\Users\kbaas\eclipse-workspace\Servers\ServerLibrary at localhost-config\context.xml`

## Observed format (verified by byte inspection, get-latest state)

| Property | `server.xml` | `context.xml` |
|---|---|---|
| Line endings | CRLF | LF |
| Indentation | Tabs only | Tabs only |
| BOM | None | None |
| Encoding declaration | `<?xml version="1.0" encoding="UTF-8"?>` | same |
| Root element | `<Server port="8090" shutdown="SHUTDOWN">` | `<Context distributable="true" className="org.apache.catalina.ha.context.ReplicatedContext">` |
| Trailing whitespace | None | None |
| Approx. length | 232 lines | 185 lines |

Any tool or editor that rewrites line endings will break the diff for the whole file. Keep CRLF in
`server.xml` and LF in `context.xml`.

## server.xml layout

Indentation (one tab per level), in file order:

```text
<?xml version="1.0" encoding="UTF-8"?>
<Server port="8090" shutdown="SHUTDOWN">
<TAB><Listener .../>                          (lines 3-7, one tab each)
<TAB><GlobalNamingResources>                  (line 8)
<!-- DO NOT ADD ANYTHING TO THIS FILE UNLESS YOU -->     (line 9, NO indent)
<TAB><!-- 1: STOP YOUR SERVER -->             (lines 10-16, one tab each)
<TAB><!-- <Resource ... template ... /> -->   (line 17, commented template, one tab)
<TAB><TAB><Resource .../>                     (live jdbc/api* entries, two tabs)
...
<TAB><!-- Oracle Connections -->              (section comments, one tab)
<TAB><!-- Other Database Types Connections -->
<TAB><!-- Active migration connections and manual switching databases -->
<TAB><!-- SPECIAL CONNECTIONS -->
<TAB><!-- Appear to not be used anymore -->
...
<TAB></GlobalNamingResources>                 (line 218, one tab)
```

Notes:

- The line 9 comment has no indent. Lines 10-16 each have one tab. Keep this as is.
- Each live `Resource` line uses two tabs (`<TAB><TAB>`), not one.
- Keep the template comment on line 17 unchanged. Do not uncomment it.
- Entries are mostly alphabetical by `name`, starting at `jdbc/apiAccident` (line 18), but some
  entries near lines 108 and 129-142 are out of order. Do not reorder existing entries. Insert
  new ones in the alphabetical position near their neighbours.

Attribute order inside each `Resource` (keep this order exactly):

```text
auth, driverClassName, maxIdle, maxTotal, maxWaitMillis, name, password, type, url,
username, validationQuery, validationQueryTimeout, then "/>" with no space before it
```

The line is a single line. Do not wrap it. The `Resource` tag reads as:

Naming convention: the SQL login is `api` + the database name (for example `apiAccident`,
`apiAddressChange`, `apiAccelaIntegration`). The JNDI name is `jdbc/api` + the database name.
Use `username="api<Database>"`, not a shared login.

```text
<TAB><TAB><Resource auth="Container" driverClassName="com.microsoft.sqlserver.jdbc.SQLServerDriver" maxIdle="1" maxTotal="10" maxWaitMillis="-1" name="jdbc/<Name>" password="<password>" type="javax.sql.DataSource" url="jdbc:sqlserver://<server>.ad.milwaukee.gov;DatabaseName=<Database>;" username="<login>" validationQuery="SELECT 1" validationQueryTimeout="10"/>
```

Fixed values across entries: `auth="Container"`, the SQL Server driver class, `maxIdle="1"`,
`maxTotal="10"`, `maxWaitMillis="-1"`, `type="javax.sql.DataSource"`, `validationQuery="SELECT 1"`,
`validationQueryTimeout="10"`. Only `name`, `password`, `url`, and `username` vary.

## context.xml layout

```text
<?xml version="1.0" encoding="UTF-8"?>
<Context distributable="true" className="org.apache.catalina.ha.context.ReplicatedContext">
<TAB><WatchedResource>WEB-INF/web.xml</WatchedResource>
<TAB><WatchedResource>${catalina.base}/conf/web.xml</WatchedResource>
<TAB><Resource auth="Container" type="javax.mail.Session" name="mail/local" .../>
<TAB><ResourceLink type="javax.sql.DataSource" global="jdbc/X" name="jdbc/X"/>   (about 180 lines)
</Context>
```

- One tab per line. No comments in this file.
- Each `ResourceLink` line has the attribute order `type`, `global`, `name`, then `/>`.
- The `global` and `name` values are identical.
- Entries are alphabetical. `jdbc/apiAccident` is at line 9. Insert a new `ResourceLink` in the
  alphabetical position. Keep it on one line.

## Project and repository rules (from the server.xml header, lines 9-16)

1. Stop the server.
2. Remove all installed projects from the server.
3. Replace `server.xml` with the version from the repository (get latest).
4. Copy the formatted line and keep everything lined up.
5. Commit to the repository (TFS check-in; this workspace has `$tf`, so it is not git).
6. Add the projects back.
7. Start the server.

Before any edit to `server.xml`, confirm with the user that they have done step 3 (get latest), so
the edit applies on top of the current file.

## Editing checklist

- [ ] Keep entries alphabetical by JNDI/global name. Insert new `jdbc/api...` entries beside
  their lexical neighbours rather than at the end of `server.xml` or `context.xml`.
- [ ] Ensure a matching SQL login and database user exist before adding the JNDI entry.
  Standard KWAT Development access uses `db_datareader`, `db_datawriter`, and `EXECUTE`.
- [ ] Re-read the header comment in the target file first.
- [ ] Confirm the line ending (CRLF for `server.xml`, LF for `context.xml`) before writing.
- [ ] Use two tabs for `server.xml` `Resource` lines, one tab for `context.xml` `ResourceLink` lines.
- [ ] Match the attribute order exactly.
- [ ] Do not change any existing line. Insert only.
- [ ] Validate the XML parses using PowerShell XML parsing with `Get-Content -Raw -Path <path>`.
- [ ] Never place a real password in chat output, skill files, or memory.

---
name: kwatcontrol-ui-config
description: 'SQL Server KWATControl database: UI configuration and rendering control across all MSSQL-based web apps. Use for editing APP_TABLES, APP_TABLE_COLUMNS, APP_DROPDOWNS, APP_REPORTS, APP_SIDEBAR, APP_GRANTS, APP_ENHANCEMENTS, and other UI control tables to manage how the web UI renders tables, fields, reports, permissions, and navigation for all applications (KWAT, DPW, HHMP, etc.). Includes patterns for adding/removing fields, configuring dropdowns, managing access, and updating sidebar navigation.'
---

# KWATControl Database - UI Configuration & Rendering

## Purpose

Help an AI edit and manage KWATControl tables that define how MSSQL web applications render tables,
columns, reports, dropdowns, navigation, and access controls.

## Scope

Included: `APP_TABLES`, `APP_TABLE_COLUMNS`, `APP_DROPDOWNS`, `APP_REPORTS`, `APP_GRANTS`,
`APP_SIDEBAR`, `APP_ENHANCEMENTS`, `APP_ACCESS_FILTERS`, `APP_BADGES`, and `APP_CATEGORY`.

Out of scope: application business logic, application source changes, and creation of the existing
KWATControl database schema.

## When to Use

- Add or remove a column from a web-app table view.
- Configure a dropdown, lookup, report, sidebar item, grant, or UI enhancement.
- Change labels, sorting, filtering, form layout, or field visibility.
- Understand how KWATClient, the Services servlet, and KWATControl work together.
- Register a newly created KWAT application in KWATControl.

## Register a New KWAT App

Before adding tables or column metadata:

1. Verify the app is absent in both control environments:
   SQL-STG and SQL-ITMD.
2. Insert an `APP_CONFIG` row with `APP_NAME`, `KEY='HUMAN_NAME'`,
   `VALUE=<display name>`, `KWAT_VERSION='8'`, `ENVIRONMENT='Development'`,
   `DATABASE_TYPE='MKESQL'`, `LOGIN_TYPE='AD'`, and the environment flags.
3. Leave `DATA_SOURCE` `NULL` to use the framework default
   `jdbc/api<APP_NAME>`.
4. Insert in both SQL-STG and SQL-ITMD; these are separate databases.
5. Verify the direct insert or application-handler side effects:
   `MAIN` and `All tables` sidebar rows, All-object revoke priority `0`,
   and `ITMD Developers` grant priority `1`.

Do not continue with table/column metadata until the app registration is
confirmed on the intended environment.

## Tomcat JNDI Setup

For a new KWAT app, configure `ServerLibrary at localhost-config/server.xml`
and `context.xml` in the Eclipse `Servers` project.

- First stop the server, remove installed projects, and get latest for
  `server.xml`.
- Create or verify the SQL login `api<DatabaseName>` and database user.
- Standard Development access is `db_datareader`, `db_datawriter`, and
  `EXECUTE` on the application's procedures.
- Add server and context entries alphabetically by JNDI name. Do not append
  entries at the end or reorder existing entries.
- In `server.xml`, use the SQL Server driver, two-tab indentation, fixed
  pool/validation attributes, `jdbc/api<DatabaseName>` name,
  `sql-dev.ad.milwaukee.gov`, `DatabaseName=<DatabaseName>`, and
  `username="api<DatabaseName>"`.
- In `context.xml`, use a one-tab `ResourceLink` with identical `global` and
  `name` values.
- Preserve CRLF in `server.xml` and LF in `context.xml`.
- Never add real passwords to skill files, memory, chat, or sample SQL.
  Use the repository's existing redacted/development convention only in the
  actual Tomcat config.
- Validate both XML files, confirm the login roles, add projects back, and
  start the server.

Read [`../../shared/tomcat-server-config/SKILL.md`](../../shared/tomcat-server-config/SKILL.md)
and [`../../shared/tomcat-server-config/references/server-context-format.md`](../../shared/tomcat-server-config/references/server-context-format.md)
for Tomcat target selection and the complete formatting/editing checklist.

## Physical Schema Gate

Before drafting or changing a KWAT application's physical schema, read the
KWAT database conventions in
`DeveloperDocumentation-wysiwyg/WebContent/markdown/kwat/database-conventions.md`
and use [`../mssql-dynamic-tables/SKILL.md`](../mssql-dynamic-tables/SKILL.md)
for `DynamicSQUID`, generated CRUD procedures, lookup naming, audit columns,
indexes, and foreign-key creation.

Reject the following draft patterns:

- `CreatedAt`, `ModifiedAt`, `CreatedBy`, or `ModifiedBy`
- Foreign-key names that end in `ID`, such as `ProgramOfInterestID`
- A generic `LookupType/Label` table that replaces specific lookup entities
- Hand-written foreign-key constraints or CRUD procedure DDL in starter proposals
- Guessed field lengths or requiredness presented as confirmed requirements

## Small Comma-Separated Dropdowns

Use KWATControl `DATA_TYPE = 'dropdown simple'` for short, stable lists instead
of creating a physical lookup table. In live KWATControl, this is stored as
`dropdown simple` with a space, not `dropdown-simple`.

Before configuring the column:

1. Confirm the exact KWATControl column for the comma-separated values.
   Live schema evidence has `FK_VALUE` and `DEFAULT_VALUE` candidates; verify
   the populated metadata for comparable rows rather than assuming a field.
2. Use the value list in `APP_TABLE_COLUMNS`, not a physical lookup table, unless
   values require referential integrity, row history, activation, or shared reuse.
3. Keep only the display values in the simple list. Do not invent internal keys.
4. Mark the list source, exact label, and commas in the app documentation.
5. Apply semantic column length and UI settings separately. The simple dropdown
   does not remove the need to verify `nvarchar` length or requiredness.

## Routing Boundaries

**Use this skill instead of nearby skills when:**

- The requested change is metadata or DML in the KWATControl SQL Server configuration database.
- The goal is to change how an existing MSSQL web application renders or authorizes UI elements.

**Do not use this skill when:**

- The task changes application business logic, creates physical database schema, or implements
  Java/TypeScript behavior. Use the relevant application skill for that portion.
- Writing generic SQL queries or schema changes: use [`../../development-tools/sql/SKILL.md`](../../development-tools/sql/SKILL.md).
- Working on servlet endpoints or REST-client framework behavior: use [`../kwat-services/SKILL.md`](../kwat-services/SKILL.md).

**Pair with:**

- [`../../development-tools/sql/SKILL.md`](../../development-tools/sql/SKILL.md) for SQL design and verification.
- [`../../shared/tomcat-server-config/SKILL.md`](../../shared/tomcat-server-config/SKILL.md) for JNDI/JDBC resources and Tomcat instance configuration.
- [`../mssql-dynamic-tables/SKILL.md`](../mssql-dynamic-tables/SKILL.md) when a physical dynamic table or generated CRUD procedure must change first.
- [`../kwat-services/SKILL.md`](../kwat-services/SKILL.md) when a UI metadata change is coupled to servlet behavior.

## Inputs Expected

| Input | Description | Example |
|---|---|---|
| Application | Application being configured | `KWAT`, `DPW_Citytime`, `HHMP` |
| Table | Target table, when applicable | `Project`, `Contractor`, `WorkOrder` |
| Operation | Requested metadata change | Add column, hide field, add dropdown |
| Details | Labels, types, visibility, roles, and ordering | `Visible=1`, `EditableByRoles=Admin,Manager` |

## Outputs Produced

- Change statements: scoped `INSERT`/`UPDATE` SQL for KWATControl.
- Verification queries: SQL proving the intended rows changed.
- Before/after summary: what changed, why, and what was tested.

## Read Only What You Need

- [`Schema verification`](../../development-tools/sql/references/schema-verification.md) -
  read before database-backed application changes or when using KWATControl to
  discover exact field names, `SELECT_FROM`, and foreign-key mappings while an
  application database is unavailable. Configuration proves mappings, not lookup values.
- [`references/core-tables.md`](references/core-tables.md) - table and column meanings.
- [`references/workflows.md`](references/workflows.md) - operation-specific SQL procedures.
- [`references/architecture-flow.md`](references/architecture-flow.md) - metadata flow, caching, and rendering.
- [`references/cache-invalidation.md`](references/cache-invalidation.md) - changes not appearing after an update.
- [`examples/add-contractor-columns.md`](examples/add-contractor-columns.md) - complete column example.
- [`examples/dropdowns-and-lookups.md`](examples/dropdowns-and-lookups.md) - complete dropdown example.

## Ground Truth Projects

Consult source projects when metadata behavior is unclear:

| Project | Use for |
|---|---|
| `KWATControlMSSQL` (eclipse-workspace) | Metadata assembly, caching, and permission filtering |
| `itmdutil\src\future_package_layout` (eclipse-workspace) | CoreServices3 persistence, metadata assembly, caching, SELECT_FROM handling, and SQUID calls. Ignore `deprecated\` folders. |
| `KWATClient` (eclipse-workspace) | Frontend metadata consumption, widgets, and rendering |
| `KWATDocumentation` (developer docs, `DeveloperDocumentation-wysiwyg\WebContent\markdown\kwat`) | Architecture, load order, conventions, RLS, reports, and templates |

This skill documents what to change; source code determines how the application consumes it.

## Safety and Quality Rules

- Never delete from KWATControl without a backup; set `Active = 0` first when possible.
- Always filter by the correct `ApplicationID`; an unscoped query can affect another application.
- Resolve actual `TableID`, `ColumnID`, `ReportID`, and role IDs before writing DML.
- Update `DisplayName` with `ColumnName` unless automatic `HUMAN_NAME` generation is intentional.
- Use semantic types such as `email`, `phone`, `address google`, `date`, and `textarea` when supported.
- Before adding a view to an app, check the base table's APP_TABLES row for `SELECT_FROM`. The view itself needs no row. A dropdown or autocomplete target table does need one, or the request hangs (see [architecture-flow.md](references/architecture-flow.md#selectfrom-and-app_tables-registration)).
- For file attachments, use `FK_ID` data type `attachments` and verify the parent-key mapping.
- Test in non-production first, document the reason, and verify the UI after every change.
- Sidebar items: only children under a heading are clickable. Never put a link in a top-level (`MENU_PARENT` empty) row. Verify by clicking the item in the browser and confirming its content loads; a blank panel is a failure.
- Check dependent dropdowns, grants, caches, and generated CRUD procedures before finalizing.

## Validation Checklist

- [ ] Correct `ApplicationID` and object IDs retrieved.
- [ ] INSERT/UPDATE syntax is scoped and verified.
- [ ] `Active`, visibility, editability, and ordering values are intentional.
- [ ] Dropdown source matches an existing category.
- [ ] Grants do not lock out intended users.
- [ ] Verification query returns expected rows.
- [ ] A representative UI test confirms the change.

## Related Skills

- [`../../development-tools/sql/SKILL.md`](../../development-tools/sql/SKILL.md) - general SQL.
- [`../mssql-dynamic-tables/SKILL.md`](../mssql-dynamic-tables/SKILL.md) - generated CRUD and dynamic table changes.
- [`../../development-tools/java/SKILL.md`](../../development-tools/java/SKILL.md) - application code that reads KWATControl at runtime.

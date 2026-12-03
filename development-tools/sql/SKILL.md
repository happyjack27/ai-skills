---
name: sql
description: 'Use for writing, optimizing, or explaining SQL: queries, DDL/schema changes, stored procedures, views, indexes, and execution-plan/performance review across SQL Server (T-SQL), PostgreSQL, MySQL, SQLite, and Oracle.'
---

# SQL Skill

## Purpose

Help an AI write, optimize, and explain SQL queries and schema changes.

## Scope

- ANSI SQL plus common dialects: SQL Server (T-SQL), PostgreSQL, MySQL, SQLite, Oracle.
- DDL (CREATE, ALTER, DROP), DML (SELECT, INSERT, UPDATE, DELETE), stored procedures, views, indexes.
- Out of scope: NoSQL, ORM-generated queries (see relevant language skill folders).

## When to Use

- User needs a query, stored procedure, view, or schema change.
- User needs query optimization or an execution plan review.
- User needs data migration or transformation logic in SQL.

## Routing Boundaries

**Use this skill when:**

- The request is generic SQL, DDL, DML, or performance work without a stronger domain-specific workflow.

**Use a specialized skill instead when:**

- The work is DPW Oracle-to-SQL Server migration routing, cutover, or refresh: use [`../../dpw-migration/migration-operations/SKILL.md`](../../dpw-migration/migration-operations/SKILL.md).
- The work uses `development.DynamicFile` or `development.DynamicSQUID` for standardized file tables: use [`../../kwat-webapps/mssql-dynamic-tables/SKILL.md`](../../kwat-webapps/mssql-dynamic-tables/SKILL.md).
- The work configures KWATControl UI metadata: use [`../../kwat-webapps/kwatcontrol-ui-config/SKILL.md`](../../kwat-webapps/kwatcontrol-ui-config/SKILL.md).
- The work changes Accela record types, workflows, or event scripts: use the relevant skill under [`../../accela-platform/`](../../accela-platform/).

**Pair with:**

- A domain-specific skill when SQL is only one part of a migration, application, or metadata change.

## Inputs Expected

| Input | Description |
|---|---|
| Schema | Table names, columns, data types, keys, sample data |
| Goal | What the query should return or accomplish |
| Dialect | SQL Server, PostgreSQL, MySQL, etc. |
| Performance constraints | Row counts, indexes available |

## Outputs Produced

| Output | Format | Description |
|---|---|---|
| Query | SQL code block | Ready to execute |
| Schema change | DDL SQL block | Migration script |
| Explanation | Prose | How and why the query works |

## Workflow

### KWAT physical-schema gate

When the task creates or changes a KWAT SQL Server application schema, stop and
apply the [KWAT schema naming conventions](../../kwat-webapps/mssql-dynamic-tables/SKILL.md)
before writing physical DDL:

- singular CamelCase tables;
- `ID` primary keys;
- `FK_<Table>` foreign-key columns, never `*ID` suffixes;
- `InsertedDate`, `InsertedBy`, `UpdatedDate`, and `UpdatedBy` audit columns;
- `VW_` views and `OO_`/`MO_`/`MM_` join tables;
- separate lookup tables or justified `LU_` tables, not a guessed generic EAV lookup;
- generated foreign keys and CRUD procedures, not hand-written starter DDL.
- small stable lists may use KWATControl `DATA_TYPE='dropdown simple'` instead
  of physical lookup tables; store the values in the verified metadata field.

Verify all names and types against live metadata or verified source. Mark
unconfirmed requirements as provisional. Do not convert spreadsheet copy or
sample values into database facts.

1. Verify the dialect, exact schema, keys, joins, and relevant lookup values against
   database metadata before writing queries or database-backed application code.
   Do not infer field names, casing, status codes, or foreign-key meanings from
   conventions or existing unverified code. For SQL Server discovery and the City
   of Milwaukee Windows-authentication fallback (SQL-STG, then SQL-DEV) and
   KWATControl metadata fallback, read
   [`references/schema-verification.md`](references/schema-verification.md).
2. Write the query with the formatting rules below.
3. Explain any non-obvious joins, window functions, or CTEs.
4. For any performance work, follow [`references/plan-first-optimization.md`](references/plan-first-optimization.md):
   read the execution plan before and after every change, starting with the **estimated** plan
   (`scripts/get-plan.ps1 -Estimated`, executes nothing) and then the actual plan, judge the
   algorithm against what it should be in theory for each scenario (one key, narrow filter, wide
   filter, unfiltered full pass and any metadata probe), prove the results are unchanged, and
   measure elapsed time **last**. Never accept "it ran faster" as evidence that a plan is sound.
5. Suggest or create indexes only after the plan shows the need (a scan of a large table for a
   small result, an eager index spool, a key lookup with many executions); prefer widening an
   existing index with `INCLUDE` over adding a near-duplicate.

## Quality Standards

- Keywords uppercase: `SELECT`, `FROM`, `WHERE`, `JOIN`, `ON`.
- Keep clause keywords flush left: `FROM`, `JOIN`, `LEFT JOIN`, `ON 1 = 1`, and `WHERE 1 = 1`.
- Put each table name on its own line immediately below `FROM` or a `JOIN` clause.
- Use `ON 1 = 1` for multi-predicate joins, then indent each join predicate with tabs.
- Use `WHERE 1 = 1` for multi-predicate filters, then indent each filter predicate with tabs.
- Use tabs for SQL indentation; do not replace aligned predicate indentation with spaces.
- Put continuation expressions and predicates on separate lines, with one logical condition per line.
- Use CTEs (`WITH`) over nested subqueries for readability.
- Always use explicit `JOIN` syntax — never implicit comma joins.
- Include a `WHERE` clause on UPDATE/DELETE; note when a full-table operation is intentional.
- Use parameterized queries in application code — never concatenate user input.

## Common Mistakes

- `SELECT *` in production code — always name columns.
- Missing `GROUP BY` columns when using aggregates.
- Using `!=` instead of `IS NOT NULL` for null checks.
- Forgetting that `NULL` comparisons require `IS NULL` / `IS NOT NULL`.
- **Judging a performance change by elapsed time or by filtered test runs only.** Elapsed time
  depends on cache and noise, and filtered scenarios hide the defects that dominate a full pass:
  one view had an 18.75-million-row eager spool and a 25 s full pass while every filtered test
  ran under a second. Read the plan first.
- Hinting or rewriting because a scan "looks bad" without checking the table size, the result
  size, and the estimate: a hash join over a mid-size table is often the correct plan.
- Comparing `float` sums with exact `<>` in a rule, then treating run-to-run differences as a
  rewrite bug. Establish whether the original differs from itself first.

## Validation Checklist

- [ ] Exact column names/casing, keys, joins, and business lookup values verified; evidence source identified.
- [ ] Query runs without syntax errors on stated dialect.
- [ ] Results verified against sample data.
- [ ] No `SELECT *` in final output.
- [ ] UPDATE/DELETE has a `WHERE` clause (or intentional omission is noted).
- [ ] User input is parameterized, not concatenated.
- [ ] Performance work: estimated and actual plans captured before and after for each scenario
      (including the unfiltered pass), no unexplained large-table scan, spool, or lookup storm;
      results proven identical (columns and rows, both directions); elapsed time measured last.

## Examples

Read [`examples/sql-format.md`](examples/sql-format.md) for the required clause and indentation layout. See the other files in `examples/` for dialect and query-pattern examples.

## Resources

- [`references/plan-first-optimization.md`](references/plan-first-optimization.md): open for any
  slow query, view, or procedure, before rewriting or indexing. Holds the plan-first loop, how to
  read spools, scans, lookups, and estimates, query shapes that cause bad plans, and the
  verification procedure.
- [`scripts/get-plan.ps1`](scripts/get-plan.ps1): run to summarize a SQL Server plan (estimated
  without executing, or actual): optimizer status (including early abort and compile time),
  large-table access (seek versus scan), spools, lookups, sorts, misestimates, missing-index
  hints, and the heaviest operators. Windows authentication.
- [`scripts/find-misestimates.ps1`](scripts/find-misestimates.ps1): run on a saved actual
  `.sqlplan` (use `get-plan.ps1 -SavePlan`) to list operators whose estimated and actual rows
  differ by a chosen factor.

## Related Skills

- [`../../shared/coding-standards.md`](../../shared/coding-standards.md)

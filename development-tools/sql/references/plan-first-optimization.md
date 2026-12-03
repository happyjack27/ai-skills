# Plan-first query optimization (SQL Server)

Open this when a query, view, or procedure is slow, when rewriting one for speed, or before adding an index. The rule: **read the execution plan before and after every change, and treat elapsed time as the last, weakest check.** A plan is a constant-time lookup that shows the actual algorithm, so it can be judged against what the algorithm should be in theory. Elapsed time depends on cache state, concurrency, and the sample you happened to pick, and it hides defects that only dominate at full scale.

## The loop

1. **Name the scenarios.** At least: one key (a single record), a narrow range or filter (a day, a week, one project), a wide filter (a whole agency or customer), and unfiltered (full pass, and any framework "metadata probe" that runs the query with no filter or `TOP 1 ... ORDER BY`). Filtered scenarios hide spools and scans that dominate the full pass.
2. **Say what the plan should be in theory.** One key: nested loops with index seeks on every large table. Wide filter or full pass: hash joins over scans of the filtered inputs, each large table read about once, no sort of an unbounded set. A scan is wrong only where a seek was possible and the row count is small relative to the table.
3. **Get the estimated plan first** (`scripts/get-plan.ps1 -Estimated`). It executes nothing, so it is safe at any scale and takes milliseconds. Compare against the theory in step 2.
4. **Get the actual plan** (`scripts/get-plan.ps1`, without `-Estimated`) when the estimated plan looks right or when estimates are suspect. It adds actual rows, executions, and CPU per operator. Save the `.sqlplan` before and after each change.
5. **Change one thing**, then repeat steps 3-4 and diff: access method per big table, spools, sorts, lookups, estimated cost, logical reads.
6. **Prove the results are unchanged** (see Verification), then **measure elapsed time last**, warm, median of several runs.

## What to look for in a plan

| Signal | Meaning | Usual fix |
| --- | --- | --- |
| Scan of a table with a large row count and no seek predicate, where the query returns few rows | Index not usable, or the filter does not reach the table | Make the predicate sargable; drive the join from the filtered table; correlate the join (`CROSS APPLY` or `OUTER APPLY`); add or widen an index |
| **Eager Index Spool** (or Table Spool) | The optimizer is building a temporary index at run time because none exists that finds the rows and carries the needed columns | Create the index it is imitating: seek keys as the key columns, spool output columns as `INCLUDE`. Widen the existing one with `DROP_EXISTING = ON` rather than adding a near-duplicate |
| Key Lookup with a high execution count | A non-covering index was chosen, then each row went back to the clustered index | Add the looked-up columns as `INCLUDE` |
| Estimated rows far from actual rows (10x or more) | Statistics, parameter sniffing, or a predicate the optimizer cannot estimate | Check statistics sampling (`sys.dm_db_stats_properties`), fix the shape; do not hint until the cause is known |
| Sort or hash aggregate over an unbounded set | `UNION` (de-duplicates), `ORDER BY`, `DISTINCT`, `GROUP BY` over everything | `UNION ALL` where branches cannot overlap; push `TOP` and `ORDER BY` below joins; aggregate per key with `OUTER APPLY` |
| Predicate shown as a residual `Filter`, `PROBE(Opt_Bitmap...)` | Bitmap-assisted hash join: normal and cheap at mid-size cardinalities | Leave it unless the scanned table is large and the result is tiny |
| `PlanAffectingConvert` warning | Implicit conversion on a join or filter column stops seeks | Match types |
| `TOP n ... ORDER BY` over a view with no filter | Row goal cannot help: everything is evaluated, then sorted | Change the caller (for example `SELECT TOP 0 *` for column metadata), not the view |
| Optimizer `earlyAbort=TimeOut` on the statement (`get-plan.ps1` prints it on the `OPTIMIZER:` line) | The optimizer stopped searching before it finished, so the plan is the best found so far. In a stack of views the optimizer flattens every layer into one join graph, and extra outer joins multiply the orderings. Each layer alone may compile fully; the combination does not | Shrink the outer join graph: fetch label-only columns with scalar lookups (`ISNULL((SELECT Label FROM t WHERE t.ID = x.FK), N'')`, which keeps NOT NULL metadata) instead of `INNER JOIN`, after proving no row can be dropped (no orphan keys, NOT NULL foreign keys). Test variants cheaply with scratch views and estimated plans. A materialized table removes the problem. A timeout on an already cheap plan (cost under 1, no big scans) is harmless. `GoodEnoughPlanFound` is fine |
| `MemoryGrantWarning: Excessive Grant` (requested far above used) | Row estimates too high, often because a predicate on a computed `CASE` falls back to a guess (50%) | Usually inherent; note it for concurrency risk rather than chasing it |

Do not force seeks with hints because a scan looks ugly. A hash join with a scan is the cost-based right answer at a few hundred to a few thousand outer rows over a mid-size table. Intervene when a **large** table is scanned for a **tiny** result, when a spool appears, or when the estimate is wrong by orders of magnitude.

## Query shapes that repeatedly cause bad plans

- **`CROSS JOIN` of rows with a rule table plus one giant `CASE` on the rule id**: every row is multiplied by every rule and every branch is evaluated, then filtered. Evaluate the rules in a `CROSS APPLY (VALUES (rule_id, CASE ...))` so each worker is read once, and filter on the result.
- **Unfiltered `GROUP BY` subqueries joined to a wide base**: a filter on the outer rows cannot reach them. Make them correlated `OUTER APPLY` aggregates, or confirm the optimizer already seeks (check the plan first; sometimes it already does).
- **`UNION` of N near-identical selects over the same table** (one per column): replace with one pass and `CROSS APPLY (VALUES ...)`.
- **A join with `OR` in the predicate**: split into mutually exclusive branches (`UNION ALL`) so each branch is seekable. Keep exactly the same rows, including duplicates.
- **Date or weekday arithmetic in a join predicate** (`DATEPART(...) = n`) and `FORMAT()`: not sargable, and `FORMAT` is slow. Derive the value from the key you already have.
- **gather the join-graph evidence before accepting a deep view stack**: check the optimizer line of `get-plan.ps1` for every layer and for the whole; if each layer compiles fully and the combination times out, the combination is the problem.
- **A pivot that drives from a small helper table (`WeekDays`) and outer-joins the big table**: the optimizer spools the big table, or walks it one worker at a time. Drive the correlated aggregate from the big table filtered by the key, and compute the weekday from the stored day number (`DATEADD(DAY, DayNumber - 7, WeekEnding)`) and the labels arithmetically. One view went from a 22.6 s full pass to 5.6 s this way.

## Verification

1. Save the current definition to a rollback file. Create a scratch copy of the original (`zz_tmp_orig_<name>`, rename only) and `ALTER` the real object inside a transaction. Generate long `ALTER` statements from the saved text with a script; do not retype them.
2. **Columns:** `sys.columns` of the scratch original `EXCEPT` the new object, zero differences (name, order, type, length, precision, scale, nullability).
3. **Rows:** `SELECT *` of both into temp tables, `EXCEPT` in both directions, zero differences. For big views run this async with a long command timeout.
4. **Floating-point columns:** exact `<>` on `float` sums flips with plan shape. Compare with a tolerance only where the business rule allows it; otherwise report the differing rows and their distance from the threshold. A view that differs from itself between runs is non-deterministic, not wrong in the rewrite.
5. **Plans before and after** saved as `.sqlplan` files; summarize access method per large table, spools, lookups, sorts, estimated cost, logical reads (`SET STATISTICS IO ON`).
6. **Elapsed time last**: warm run discarded, then the median of three or more, at every scenario including the full pass.
7. Drop all scratch objects.

## Index changes

- Prefer widening an existing index (`CREATE INDEX ... WITH (DROP_EXISTING = ON)` with `INCLUDE`) over adding a near-duplicate; check size (`sys.allocation_units`) before and after.
- Write the rollback script next to the change script.
- Statistics are cheap to test and rarely the cause: check `rows_sampled` versus `rows` and `last_updated` first; update with `FULLSCAN` only on the statistic that drives the estimate and see whether the plan changes. If it does not, the cause is elsewhere.
- In production, indexes and statistics changes belong to the DBA process; state them as a separate deployment item.

## Test the call the application actually sends

Plans measured with a hand-written `WHERE key = 'guid'` can be wrong for the application, because generated and framework code often builds a different predicate. Capture the real statement (read the generated procedure, or use `get-plan.ps1 -PlanMatching` on the procedure call) and plan that.

- **`LIKE` on a `uniqueidentifier` (or any non-text) key column** converts every row to text, so no index seek is possible. A generated Select procedure that filtered `[FK_Payroll] LIKE @FK_Payroll__Like` read every big table (4.5 s, 13 large scans) for one payroll, versus 0.03 s with `=`. Fix in the generator or the procedure: when the value parses as the column's type, build `AND [col] = TRY_CAST(@p AS uniqueidentifier)` (sargable, still handles case and format) and keep `LIKE` only for genuine patterns. Check the generator (`development.DynamicSQUID`) before hand-editing, and keep the hand edit in a script that can be re-applied, because regenerating overwrites it.
- Use `scripts/get-plan.ps1 -PlanMatching '<text>'` when a procedure or `sp_executesql` returns several statement plans (it picks the one whose statement text contains the marker, for example `#StagedQuery`).

## When the optimizer cannot be helped: materialize with a safe fallback

If every layer compiles fully but the stacked view times out the optimizer, or a view is inherently a full pass, cache the result in a table and keep the original view as the source of truth. Pattern that worked (and was proven row-identical to the live view over 1.6 million rows):

- A per-key flag table: `IsCurrent bit NULL`, where NULL (or a missing row) means stale and only 1 means current, plus an `InvalidationCount` that every invalidation increments. A refresh captures the counter, computes, and marks current only `WHERE InvalidationCount = captured`, so a save that happens during the refresh cannot be overwritten as current.
- Invalidate with set-based `AFTER INSERT, UPDATE, DELETE` triggers that only run a small `UPDATE` of the flag table. For a parent table, compare old and new values of the columns the logic reads (`EXISTS (SELECT i.cols EXCEPT SELECT d.cols)`); `UPDATE(column)` is true whenever the column appears in a `SET` list, even when its value did not change, and existing triggers often re-write many columns.
- **In a trigger, test `@@ROWCOUNT` before `SET NOCOUNT ON`**: any `SET` statement resets `@@ROWCOUNT` to 0, so the other order silently makes the trigger do nothing. A test that edits a row inside a rolled-back transaction and reads the flag caught this; always test every trigger that way.
- Bulk maintenance code that runs `DISABLE TRIGGER ALL` bypasses invalidation. Find it (`sys.sql_modules LIKE '%DISABLE TRIGGER%'`), and invalidate everything at its common "enable" step.
- The read path refreshes only the stale keys in the query's scope (bounded, under an application lock with a timeout), reads the cache when the scope is fully current, and falls back to the live view on any error, timeout, or when too many keys are stale. It never returns a stale answer.
- A refresh procedure that writes tables is safe for read-only callers when it is a static (non-dynamic) procedure owned by the same owner as the tables: ownership chaining applies. Dynamic SQL inside it would break the chain. Verify with `EXECUTE AS USER` on a temporary `WITHOUT LOGIN` user.
- Prove it: columns identical (`sys.columns` `EXCEPT`), all rows identical both directions between the cached and live views, stale/edit/rollback behavior, the too-many fallback, concurrency from several sessions, and the real call timings and plans before and after.

## Gotchas found the hard way

- `ActualCPUms` and `ActualElapsedms` in row-mode plans are cumulative with the operator's children; subtract the child to find an operator's own cost.
- In the plan XML, `EstimateRows` is the estimate for **all executions** of an operator (SSMS divides it by the executions to show "per execution"). Compare it directly with the summed actual rows; do not multiply by executions. `scripts/find-misestimates.ps1 -Plan <file.sqlplan>` lists operators whose estimate and actual rows differ by 4x or more.
- Compile time is part of the elapsed time of a filtered query on a deep view (here 300-500 ms of a 0.9 s run). An application that parameterizes caches the plan, so compile is paid once per plan; do not chase it with index changes.
- `PRINT` truncates at 4,000 characters; do not use it to capture generated definitions. Read `OBJECT_DEFINITION` instead.
- Estimated plans for a query with a literal and the same query with a subquery or variable can differ a lot (the optimizer cannot sniff a subquery). Test with the form the application actually sends.
- A fast filtered scenario proves little. The same view had an 18.75-million-row spool and a 25 s full pass while every filtered test was under a second.

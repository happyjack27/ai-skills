---
name: paving-estimates
description: 'Use for City of Milwaukee DPW Paving Estimates (PAV_PROJ, PAV_ESTIMATES, PAV_EST_QUANTS, PAV_ACT_QUANTS, PAV_PARTIAL_PAYMENTS, BID_NOTICES, BID_CONTRACTS) contract, project-grant, estimate, contractor, and actual-quantity consistency; includes Oracle verification, rollback, and 68417-style posting corrections.'
---

# Paving Estimates Data Integrity

## Purpose

Reconcile Paving Estimates across its contract, project, estimate, bid notice,
contractor, quantity, and payment records without guessing identifiers or
silently changing payment history.

## Scope

- Oracle DPWP/DPW tables owned by Paving Estimates and Bid Notices.
- `PAV_PROJ`, `PAV_ESTIMATES`, `PAV_EST_QUANTS`, `PAV_ACT_QUANTS`,
  `PAV_PARTIAL_PAYMENTS`, `PAV_PARTIAL_PYMTS_DETAIL`, `BID_NOTICES`,
  `BID_CONTRACTS`, `BID_BIDS_RCVD`, and `BID_CONTRACTOR`.
- Read-only investigation, guarded Oracle updates, verification, rollback, and
  AI-memory handoff.

Out of scope: Accela configuration, Crystal Reports, and DPW Oracle-to-SQL
Server migration refresh operations. Pair with
[`../../dpw-migration/migration-operations/SKILL.md`](../migration-operations/SKILL.md)
when the task is migration/routing rather than Paving Estimates data integrity.

## When to Use

- An official notice, contract, project grant, PNOKEY, estimate, or contractor
  is inconsistent across Paving Estimates tables.
- Actual quantities post to the wrong contract or project.
- A leading-space project grant is used to preserve a unique PAV_PROJ key.
- Partial payments or awarded-bid records exist and must not be overwritten.

## Data-Chain Rules

1. Identify the authoritative chain by Official Notice year/number, `PROJ_SEQ`,
   executed contract number, PNOKEY, and estimate number.
2. Verify in this order:
   `BID_NOTICES` -> `BID_CONTRACTS` -> `PAV_PROJ` -> `PAV_ESTIMATES` ->
   `PAV_EST_QUANTS` -> `PAV_ACT_QUANTS` -> payment/detail records.
3. Treat PAV_PROJ.PROJ_GRANT uniqueness as a hard database constraint.
   Verify exact leading spaces; `SM494220012` and ` SM494220012` are not the
   same PAV_PROJ key.
4. Correct one complete chain. Do not update PAV_ACT_QUANTS or PAV_EST_QUANTS
   from a contract number alone.
5. Preserve award, bid, payment, payment-detail, and approval history unless
   an explicitly approved change targets one of those tables.
6. Never infer a PNOKEY or estimate from an email or screenshot. Recheck the
   record in Oracle.

## Implied Relationships

- `BID_NOTICES.NOTICE_NUM + YEAR` -> `BID_CONTRACTS.NOTICE_NUM + YEAR + PROJ_SEQ`.
- `BID_CONTRACTS.CONT_NUM` -> `PAV_PROJ.CONT_NUM`.
- `PAV_PROJ.BID_NUM + BID_YEAR + BID_PROJ` -> matching BID_CONTRACTS row.
- `PAV_PROJ.ESTIMATE` -> `PAV_ESTIMATES.ESTIMATE`.
- `PAV_PROJ.PROJ_GRANT` -> `PAV_EST_QUANTS.PROJ_NUM` and
  `PAV_ACT_QUANTS.PROJECT`.
- `PAV_EST_QUANTS.EST_NUM` -> PAV_ESTIMATES.ESTIMATE/PAV_PROJ.ESTIMATE.
- `PAV_ACT_QUANTS.CONTRACT` -> PAV_PROJ/BID_CONTRACTS.CONT_NUM.
- `PAV_ACT_QUANTS.EST_NUM` -> PAV_PROJ.ESTIMATE/PAV_EST_QUANTS.EST_NUM.
- `PAV_PARTIAL_PAYMENTS.CONT_NUM/PYMT_NUM` -> PAV_PROJ/BID_CONTRACTS and payment
  detail rows.
- `PAV_PARTIAL_PAYMENTS.CONTRACTOR_NUM` -> BID_CONTRACTOR.REC_NUM.
- `PAV_PROJ.CONTRACTOR` and BID_BIDS_RCVD.RECV_CONT -> BID_CONTRACTOR.REC_NUM.

## Actual Quantities UI Rule

The Paving Estimates Actual Quantities tab uses `PAV_ACT_QUANTS.PROJECT` for
loading: entering an estimate resolves through PAV_PROJ.ESTIMATE to
PAV_PROJ.PROJ_GRANT, then executes `WHERE project=?`. Repair candidate rows
using exact PROJECT, EST_NUM, and CONTRACT values. Do not move every
C683240076 or every SM494220012 row.

## 68417 Verified Chain

- 2024 contract C683240076: PNOKEY 24908, grant SM494220012.
- 2026 contract C683260057: PNOKEY 26389, estimate 60057,
  grant ` SM494220012`, Official Notice 18-2026-1.
- PNOKEY 25764/ST211250133/3260057 is a separate old record.
- Lalonde Contractors Inc is BID_CONTRACTOR key 1281.
- PAV_ACT_QUANTS for C683260057 must reconcile to:
  PROJECT ` SM494220012` and EST_NUM `31152`.
- Estimate 31152 is confirmed correct on PAV_EST_QUANTS; do not change it to
  estimate 60057.
- In the 68417 incident, PAV_PROJ PNOKEY 26389/estimate 60057 was out of
  agreement with PAV_EST_QUANTS rows still showing EST_NUM 31152. Correct
  PAV_EST_QUANTS and PAV_ACT_QUANTS in separate, backed-up operations.

Email contract identifiers containing C523240076/C523260057 in Request 68417
appear to be transcription/letter substitutions. Verify against Oracle and
BID_CONTRACTS; the verified IDs are C683240076/C683260057.

## Workflow

1. Read the latest email and screenshots first.
2. Save the requester-observed symptom and attachment evidence.
3. Run read-only consistency queries.
4. Capture exact before-state for PAV_PROJ, PAV_ESTIMATES, PAV_EST_QUANTS,
   PAV_ACT_QUANTS, and payment/detail rows.
5. Use `ROLLBACK` if the post-check differs or a verification condition fails.
6. Use `COMMIT` only after the complete chain is verified and no unrelated
   payment/award fields changed unexpectedly.

## Validation Checklist

- [ ] BID_NOTICES/ BID_CONTRACTS notice, year, sequence, and contract agree.
- [ ] PAV_PROJ PNOKEY, contract, estimate, grant, and bidder agree.
- [ ] PAV_ESTIMATES estimate and exact grant agree when the header exists.
- [ ] PAV_EST_QUANTS EST_NUM/PROJ_NUM agree exactly.
- [ ] PAV_ACT_QUANTS CONTRACT/PROJECT/EST_NUM agree exactly.
- [ ] PAV_PARTIAL_PAYMENTS and detail contractor/contract links remain valid.
- [ ] BID_BIDS_RCVD awarded bidder agrees with PAV_PROJ contractor.
- [ ] Before-state snapshot exists for rollback.

## Resources

- Use the ai-memory checkpoint for Request 68417:
  [`C:\Users\kbaas\git\ai-memory\working\mkesdp-tickets\68417\itdesk-68417-dpw-apps-issue.md`](C:/Users/kbaas/git/ai-memory/working/mkesdp-tickets/68417/itdesk-68417-dpw-apps-issue.md)
- Use the consistency SQL:
  [`C:\Users\kbaas\git\ai-memory\working\mkesdp-tickets\68417\oracle-consistency-checks.sql`](C:/Users/kbaas/git/ai-memory/working/mkesdp-tickets/68417/oracle-consistency-checks.sql)
- Use the guarded update SQL:
  [`C:\Users\kbaas\git\ai-memory\working\mkesdp-tickets\68417\oracle-consistency-fix.sql`](C:/Users/kbaas/git/ai-memory/working/mkesdp-tickets/68417/oracle-consistency-fix.sql)
- Use the rollback snapshot:
  [`C:\Users\kbaas\git\ai-memory\working\mkesdp-tickets\68417\oracle-rollback-snapshot.sql`](C:/Users/kbaas/git/ai-memory/working/mkesdp-tickets/68417/oracle-rollback-snapshot.sql)

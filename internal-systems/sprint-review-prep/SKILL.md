---
name: sprint-review-prep
description: 'Prepare for recurring Azure DevOps sprint reviews and Sprint Review meetings: find the invite, identify assigned work items, review status, effort, completion, carry-over, blockers, risks, dependencies, and decisions, then produce a concise meeting update.'
---

# Sprint Review Prep

## Purpose

Prepare each team member for a sprint review by turning the Azure DevOps sprint board into a concise, evidence-based meeting update.

## Scope

- Locate the recurring Sprint Review calendar invite and record its date, time, organizer, and attendees.
- Identify the user's assigned work items in the current sprint.
- Verify status, remaining effort, completed work, in-progress work, carry-over risk, blockers, risks, dependencies, and decisions needed.
- Update or draft work-item changes only when explicitly requested.
- Prepare a short spoken or written update for the meeting.

## When to Use

- A user asks to prepare for "Sprint Review", "Third Party Systems Projects: Sprint Review", or a similar recurring review.
- A Sprint Review invite says the Azure DevOps Sprint Board is the source of record.
- The user asks to check assigned work, board status, blockers, carry-overs, or readiness before a review.

## Routing Boundaries

**Use this skill instead of generic meeting or work-item triage when:** the task is tied to a named recurring Sprint Review and live Azure DevOps/TFS board preparation.

**Do not use this skill when:** the task is an ordinary Outlook meeting, a one-off status meeting without sprint-board work, or unrelated TFS administration.

**Pair with:** `tfs-boards` for board queries and work-item updates; `outlook-email` for invitation or follow-up mail; `teams-updates` only for the separate weekly Teams Updates workflow.

## Workflow

1. Read the matching calendar appointment. Record organizer, meeting time, location/link, required attendees, and optional attendees.
2. Do not accept, decline, join, or modify the invitation unless asked.
3. Load `tfs-boards` and identify the user's assigned work items in the current sprint.
4. Reconcile the board fields that the meeting needs:
   - Status/state
   - Remaining effort, when applicable
   - Work completed during the sprint
   - Work remaining
   - Carry-over candidate
   - Blockers, risks, dependencies, or decisions
5. Verify facts against TFS rather than infer completion or effort from titles alone.
6. Check whether any sprint item is stale, missing status/effort, or missing an explanation for a carry-over.
7. Produce a compact per-item update:
   - Work-item ID and title
   - Current state
   - Completed outcome
   - Remaining work
   - Carry-over, blocker, risk, dependency, or decision
8. Keep the spoken update to one short paragraph per item. State unknowns explicitly.
9. If the user wants board updates, show proposed field changes first and apply only after approval.

## Quality Standards

- Treat the Azure DevOps Sprint Board as the source of record.
- Separate verified board facts from estimates or follow-up questions.
- Do not claim work is complete without evidence in the work item or source repository.
- Do not create carry-overs or change effort without approval.
- Keep each review-item update short enough to present live.

## Validation Checklist

- [ ] Invite date, time, organizer, and link match the user’s meeting.
- [ ] Current sprint and assigned-item scope are explicit.
- [ ] Status, effort, completed work, remaining work, and carry-over state are checked.
- [ ] Blockers, risks, dependencies, and decisions are labeled.
- [ ] Proposed board changes are not applied without approval.
- [ ] Unknowns are called out rather than guessed.

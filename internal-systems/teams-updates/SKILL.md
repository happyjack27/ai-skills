---
name: teams-updates
description: 'Complete the weekly Microsoft Teams Updates workflow in the Teams desktop app: edit the Thursday Results Due update, enter Priority Results as Done, In progress, or Blocked, and open a new Friday update. Use for recurring weekly update requests, missed weekly updates, and Teams Updates notification messages; do not use for ordinary Teams chat or sending Teams messages.'
---

# Microsoft Teams Updates

## Purpose

Navigate Microsoft Teams Updates and complete the weekly review workflow without submitting or changing data without the user's approval.

## Scope

- Open a Thursday **Results Due** notification and edit the current weekly update.
- Update each Priority Result with **Done**, **In progress**, or **Blocked**, plus a brief note or blocker when needed.
- Open a Friday **New** notification and complete the latest weekly update form.
- Gather current project facts from the user or authoritative local/work records before inventing status text.
- Stop before submission unless the user explicitly approves submitting.

Do not send Teams messages, reply in channel threads, or create unrelated Teams requests unless separately requested.

## Programmatic Options

- Microsoft Graph and Microsoft Teams PowerShell do not provide a known public API
  for reading or editing Microsoft Teams **Updates** submissions/forms. Do not
  claim that Graph, Teams PowerShell, or an undocumented workflow endpoint
  supports this operation unless the exact API and authorization are verified.
- Prefer the signed-in Microsoft Teams desktop app and accessibility/text-based
  UI automation. Mouse/keyboard coordinate automation is slower and less exact;
  use named controls and label/text verification when the UI exposes them.
- Browser automation is only a fallback for a signed-in Teams web session. It
  must verify the exact reporting period, P1-P5 fields, edit mode, and final
  Submitted status. It must not submit without explicit approval.
- Do not inspect, reverse-engineer, or replay private app network tokens or
  session cookies. Do not create an app registration or broaden permissions as
  a shortcut for this task.

## When to Use

- The user asks to complete, edit, or catch up on a Microsoft Teams weekly update.
- The user refers to Thursday **Results Due**, Friday **New**, Priority Results, or Teams Updates notifications.
- The user says they missed Thursday or Friday and need the weekly update workflow handled.

## Routing Boundaries

**Use this skill instead of generic Teams or Outlook guidance when:** the task concerns the Microsoft Teams **Updates** app and its weekly update forms.

**Do not use this skill when:** the task is only to read or send a Teams chat message, manage Teams channels, or work in Outlook email.

**Pair with:** `outlook-email` only when email is required to verify a project status; otherwise use no paired skill.

## Workflow

1. **Open Teams and find the notification.**
   - Use the visible `ITMD - Weekly Updates` channel or Teams notifications.
   - Prefer the Thursday **Weekly Update – Results Due (Thursday)** message and then the Friday **Weekly Update – New (Friday)** message.
   - If the messages are visible on screen, click their `Updates` links directly. Do not search unless navigation is not visible.

2. **Complete Thursday first.**
   - Open the Thursday message's `Updates` link.
   - In the Updates app, open the existing current weekly update marked for editing.
   - Review each Priority Result and update its status exactly as `Done`, `In progress`, or `Blocked`.
   - For a Blocked result, add the blocker and the known next action.
   - Do not submit. Wait for the user's review or explicit submission approval.

3. **Complete Friday second.**
   - Return to the Friday **Weekly Update – New (Friday)** message.
   - Open its `Updates` link.
   - Open the most recent form at the top of the list.
   - Enter each requested result or response based on verified current work.
   - Do not submit. Wait for the user's review or explicit submission approval.

4. **Verify before pausing or submitting.**
   - Confirm the correct reporting period and correct update form.
   - Confirm names, dates, status values, blockers, and free-text entries match the user's approved wording.
   - Never infer a status for a missed workday; ask for the missing content.
   - Report exactly what was entered and what remains.
   - After scrolling or after an edit, re-read the accessibility state and use only fields whose labels and reporting-period header match.
   - Verify every changed result field by label before considering submission. Do not rely on cached indices because scroll and window resizing change them.
   - Do not add a status prefix such as `In progress —` unless the user explicitly requests it. Prefer concise outcome/next-step wording.
   - Clear accidental P5 content and P5 results when P5 was not intentionally used.
   - If the `Submit` button is disabled or required fields are empty, stop. Do not submit or infer missing answers.

## UI Navigation Safeguards

- Prefer the visible channel message and its `Updates` link over search or app-menu navigation.
- On the Updates app, read the reporting-period header and row dates before selecting a submission.
- In a weekly update edit view, start with the first visible Priority Result and work downward.
- Re-read the form after every scroll or batch of field changes. An old field index can refer to a different Priority or Priority field.
- If P1/P2 do not match the approved text after entry, stop and verify the live form instead of continuing P3/P4.
- If the form has switched to read-only mode or the wrong reporting period, stop; do not submit.
- Submission confirmation is not optional: submit only after the user explicitly approves the exact form and verify the final status is Submitted.
- A severe irreversible mistake occurred on 2026-11-18: an edit was expected to be canceled, but Submit was activated instead, so the damaged/cross-contaminated Nov 6–13 update may have been submitted. Submission cannot be reversed by canceling afterward.
- Another severe mistake occurred on 2026-11-18: the agent navigated into or acted on the Nov 13–20 pending update while the task explicitly concerned the Nov 6–13 update. The live screenshot showed "Due Nov 20" and the Nov 13–20 pending row. This was wrong-row contamination.
- Another mistake occurred on 2026-11-18: after selecting Nov 6–13, the agent assumed or attempted Edit but never confirmed that edit mode opened. It continued using read-only field states. Every Edit click must be followed by a fresh live check for both Cancel and Submit; if neither appears, treat Edit as failed and stop.
- Concurrent mouse movement or typing can interrupt Computer Use actions, invalidate coordinates, and change the active or focused control. Before UI editing, ask the user to stop using the mouse/keyboard until the edit/verification step is complete.
- Whenever using Computer Use in Microsoft Teams/Updates, explicitly tell the user not to move the mouse or type while an action is in progress. Before UI editing, ask the user to stop using the mouse/keyboard until the edit/verification step is complete.
- After a wrong-row mismatch, stop all Updates UI mutations, cancel only if already in an edit and cancellation is unambiguous, and do not attempt to recover in the same turn. Hand control back to the user or require them to place the exact Nov 6–13 submitted row on screen.
- Never confuse Submit and Cancel, especially after a P1/P2 field mismatch or an edit that should be discarded.
- Before every submission, require explicit user approval for that exact reporting period and exact final text, re-read the P1–P5 values and P5 blanks, and verify the Submit control is enabled and distinct from Cancel.
- If an edit should be discarded, never probe or retry the top-row buttons. Stop and cancel only after fresh P1/P2 verification; if cancellation is uncertain, do not act on any top-row control.

## Failure-Prevention Procedure

- One bounded objective at a time: select one exact reporting-period row, verify P1, then edit P1. Do not switch rows or attempt P1–P5 in a single unverified batch.
- Work by text labels and field IDs, not by stale numeric indices or page coordinates. Re-read after every scroll and after every mutation.
- Stop immediately on any mismatch: wrong reporting period, wrong P1 text, read-only mode, missing field, or a control whose label is uncertain.
- Preserve existing text until the exact field and exact replacement are verified twice. Never reuse a P2 text, value, or index for P1 or P5.
- P1–P5 verification is sequential and explicit:
  1. P1 text and P1 Result
  2. P2 text and P2 Result
  3. P3 text and P3 Result
  4. P4 text and P4 Result
  5. P5 text and P5 Result; P5 must remain blank unless the user filled it.
- If P1 or P2 becomes wrong, cancel or stop. Do not continue P3/P4 and do not submit.
- Do not report “filled,” “restored,” or “submitted” unless the live form state proves it. A successful tool call is not proof that the correct value reached the correct field.
- Submission is not part of restoration. Restoring a submitted update and submitting the edit are separate actions requiring separate explicit approval.
- Never identify a reporting period by the left-list position or a stale accessibility index alone. Verify the form header/date and P1 text together.
- When editing a submitted update, first read the selected row's date/status and the form's reporting-period header. If they disagree, cancel and return to the exact row.
- Do not continue editing after a row mismatch or after the Edit button fails to switch to edit mode. Cancel without saving and recover the exact row.
- Do not infer or restore old Priority Results from a neighboring reporting period. Require exact date-range verification or the user's reviewed prior text.
- Before calling the Priority review complete, verify every filled Priority against its own numbered Result field. Do not stop after P3/P4 or because P1 appears correct.
- A previous miss occurred: P1 and P3/P4 results were verified while P2 Result remained blank. Never report completion until P1 through P5 have each been read and each populated Priority Result has been confirmed or explicitly left blank.
- Screen scaling and resolution can change pixel coordinates and visual positions even when the underlying window is the same. Do not use hard-coded or screenshot-derived coordinates for commands or submissions. Prefer fresh accessibility element indices and exact text/field IDs.
- After every mouse or layout change, re-read the live accessibility tree before the next mutation. If coordinates are the only available route, first rebind and recapture a fresh screenshot, and verify the exact target label; otherwise stop instead of guessing.
- A destructive mistake occurred on 2026-11-18: while attempting to fill P2 Result, the P1 Priority field was overwritten with P2's status/result text. This happened because stale or misidentified settable field indices were reused after scrolling. Never edit P1 and P2 in separate calls unless P1 and P2 result labels and P1/P2 text are freshly re-read and matched immediately before each mutation.

## Submission Rule

Submission is a side effect. Do not click **Submit**, **Send**, or a confirmation button unless the user gives explicit approval for the exact update being submitted.

## Quality Standards

- Use the visible channel message or the Updates app as the source of the correct due update.
- Do not guess historical work performed while the user was sick.
- Preserve existing text unless the user approves a replacement.
- Never submit, save a credential, or change notifications.
- Report failures such as link navigation, sign-in, or missing forms exactly; do not claim an update was completed or submitted when it was not.

## Validation Checklist

- [ ] Thursday Results Due update opened before Friday update.
- [ ] Existing Thursday form, not a demo or unrelated report, was selected.
- [ ] Priority Result statuses use only Done, In progress, or Blocked.
- [ ] Friday update used the most recent form at the top of the list.
- [ ] No submission occurred unless explicitly approved.
- [ ] Verified entered text and remaining work were reported to the user.
- [ ] Reporting-period header and row dates match the target update.
- [ ] P1 through P4 fields are addressed only once and by their live labels.
- [ ] No accidental P5 priority or P5 result was left populated.
- [ ] Status prefixes and P5 content were removed when not approved.
- [ ] Submit button was enabled and final status was confirmed Submitted.

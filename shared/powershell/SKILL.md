---
name: powershell
description: 'Use for PowerShell scripting and command construction on Windows: avoiding parser and pipeline traps, preserving object and JSON array shapes, choosing Windows PowerShell 5.1-compatible syntax, and validating nontrivial commands before execution.'
---

# PowerShell Scripting

## Purpose

Build PowerShell commands that parse correctly, preserve object shapes, and behave predictably on
Windows PowerShell 5.1.

## Scope

Included:

- Command and script syntax
- Pipeline and statement behavior
- Arrays, object projections, and JSON serialization
- Quoting and interpolation in command strings
- Preflight parsing and focused validation

Out of scope:

- Domain-specific deployment, database, or API procedures
- Replacing security approval before writes
- PowerShell 7-only behavior unless the target host explicitly uses PowerShell 7

## When to Use

- Writing a nontrivial inline PowerShell command
- Combining loops, formatting, projections, REST calls, or JSON conversion
- Reviewing a command that fails in the parser before reaching its target
- Running Windows automation where PowerShell 5.1 is the safe baseline

## Routing Boundaries

**Pair with:** the domain skill that owns the operation, such as `tfs-boards`, `outlook-email`,
`sql`, or `ssh-servers`.

**Do not use this skill alone to authorize a deployment, server write, mail send, database change,
or other state-changing operation.**

## Workflow

1. Keep nontrivial commands simple: one operation per command or statement, with intermediate
   objects stored in named variables.
2. Assume Windows PowerShell 5.1 unless verified otherwise. Avoid PowerShell 7-only operators.
3. Do not pipe directly from language statements such as `foreach`, `if`, `try`, or `switch`.
   Collect their output first, then pipe the resulting object array.
4. Keep member-access syntax contiguous: `$_.url` is valid; `$_ .url` is not.
5. For JSON Patch or REST array payloads, preserve the outer array explicitly and verify the
   serialized shape before sending a state-changing request.
6. Parse complex scripts before running them:
   ```powershell
   $tokens = $null
   $errors = $null
   [System.Management.Automation.Language.Parser]::ParseInput(
       $scriptText, [ref]$tokens, [ref]$errors
   ) | Out-Null
   if ($errors.Count) {
       $errors | Format-List
       throw "PowerShell parse failed"
   }
   ```
7. Use a small read-only probe before adding loops, multiple requests, or state changes.

## Correct Patterns

Collect loop output before piping it:

```powershell
$out = @()
foreach ($item in $items) {
    $out += [pscustomobject]@{
        Id = $item.id
        Url = $item.url
    }
}
$out | Format-Table -AutoSize
```

Do not do this in Windows PowerShell:

```powershell
foreach ($item in $items) {
    $item
} | Format-Table
```

That shape produces `An empty pipe element is not allowed`. Similarly, keep `.Property` attached
to the variable:

```powershell
$_.url
```

not:

```powershell
$_ .url
```

Preserve a one-element JSON array:

```powershell
$body = $operations | ConvertTo-Json -Depth 10 -AsArray
```

Without `-AsArray`, PowerShell can serialize a one-element array as one object.

## Common Mistakes

- Piping directly from `foreach`, `if`, `try`, or `switch`.
- Putting whitespace between a variable and its property operator, such as `$_ .url`.
- Building a dense one-liner with nested `foreach`, projections, and pipelines before proving that
  its inner request and output shape work.
- Assuming `ConvertTo-Json` preserves a single-item array.
- Passing a hashtable where an API requires a JSON Patch array.
- Using PowerShell 7 syntax on a Windows PowerShell 5.1 host.
- Retrying the full command after a parser error instead of isolating the first failing statement.

## Validation Checklist

- [ ] The command parses with no parser errors.
- [ ] Direct pipelines begin with expressions or commands, not language statements.
- [ ] Member access has no whitespace between the value and `.Property`.
- [ ] The first request is minimal and read-only when practical.
- [ ] JSON output was inspected for required object and array shapes.
- [ ] Syntax is compatible with the verified target PowerShell version.
- [ ] State-changing commands are still covered by the domain workflow's approval.

## Quality Standards

- Follow [shared coding standards](../coding-standards.md), especially exactness, explicit error
  handling, and validation.
- Prefer a short correct command over a clever dense one.
- Report the first parser error and the corrected construct; do not treat repeated parser failures
  as target-system failures.

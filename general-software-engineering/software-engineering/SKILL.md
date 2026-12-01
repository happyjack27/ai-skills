---
name: software-engineering
description: 'Use for language-agnostic software design, architecture, data modeling, implementation, refactoring, code review, verification, and concurrency decisions.'
---

# Software Engineering

## Purpose

Help make the smallest clear change that fully meets a verified requirement, with sound design and evidence for its behavior.

## Routing Boundaries

**Use this skill for** cross-language engineering decisions and work spanning design, implementation, review, or verification.

**Do not use it instead of** a language or framework skill for technology-specific behavior, or the SQL skill for queries, schema changes, and database performance.

**Pair with:**

- [Shared coding standards](../../shared/coding-standards.md) for evidence, style, error handling, testing, and security.
- [SQL](../../development-tools/sql/SKILL.md) when database queries or schema are part of the task.
- A relevant language or domain skill for its specific contracts and gotchas.

## Design Principles

- **KISS and YAGNI:** solve the current requirement with the simplest adequate design. Avoid speculative features, configuration, layers, and extension points.
- **DRY and single source of truth:** keep each rule or fact authoritative in one place. Consolidate real duplication, not superficially similar code that has different reasons to change.
- **Cohesion and coupling:** keep related behavior together; minimize dependencies between parts and make necessary dependencies explicit.
- **Composition and separation of concerns:** assemble focused units at clear boundaries rather than building deep inheritance or one unit responsible for unrelated policies.
- **Contracts and determinism:** make inputs, outputs, invariants, failure behavior, and side effects clear. Prefer predictable results; isolate time, randomness, and external state when they affect behavior.
- **Dependency direction:** keep core policy independent of infrastructure where practical; direct dependencies toward stable rules and inject changing external boundaries.
- **Incremental and subtractive engineering:** make small behavior-focused changes, verify each step, and remove obsolete paths when safe. Do not retain code or abstractions without a current purpose.

## Architecture and Data Modeling

- Start with user-visible behavior, constraints, ownership, and system boundaries; verify existing contracts before changing them.
- Keep modules and data models aligned with domain concepts and invariants. Choose representations that make invalid states harder to express, without adding layers that do not solve a real problem.
- Keep persistence details behind an appropriate boundary. For SQL syntax, schema verification, and database-specific tradeoffs, use the existing [SQL skill](../../development-tools/sql/SKILL.md).

## Refactoring and Abstractions

- Preserve observable behavior unless a behavior change is explicitly required. Use focused tests or other evidence to establish the baseline and verify the result.
- Refactor in small steps; separate structural cleanup from behavior changes when that makes failures easier to identify.
- Keep a one-off operation direct. For example, a single caller that formats one value usually needs no generic formatter registry, plugin interface, or configurable pipeline.
- Add an abstraction when it reduces real complexity: multiple consumers share a stable policy, a volatile external boundary needs isolation, or a concrete testing or changeability problem is otherwise difficult to address. Prefer the smallest interface that solves that problem.

## Review and Verification

- Review correctness against requirements and contracts first, then edge cases, compatibility, security, error handling, maintainability, and test quality.
- Ground findings in observable behavior and evidence. Distinguish defects from preferences; line length and stylistic alternatives are not correctness issues by themselves.
- Define expected outcomes before testing. Cover meaningful success, failure, and boundary behavior; each test should focus on one coherent behavior, not necessarily one assertion.
- Verify at the narrowest useful level, then check integration boundaries affected by the change. A test that repeats the implementation's assumptions is not independent evidence.

## Concurrency

- Identify shared mutable state and specify who owns it and which invariants must hold across concurrent operations.
- Choose synchronization and visibility guarantees that protect those invariants; avoid relying on timing, sleeps, or incidental execution order.
- Make concurrency tests deterministic with explicit coordination and bounded waits. Test contention, cancellation, and failure cases when they are relevant to the contract.

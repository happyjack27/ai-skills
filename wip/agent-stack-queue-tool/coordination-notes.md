# Coordination for complex work

## Published results

- Anthropic's production Research system uses a lead agent, independent
  investigations with distinct assignments, saved plans and findings, and
  dedicated citation checking. It reports gains on its internal research
  evaluation, alongside substantial token use and synchronous waits.
  [Multi-agent Research system](https://www.anthropic.com/research/multi-agent-research-system)
- Google tested centralized, independent, decentralized, and hybrid teams.
  Coordination helped tasks that split cleanly and hurt its sequential
  planning benchmark. Use a single owner for tightly coupled work and split
  the parts that can be checked and integrated independently.
  [Scaling agent systems](https://research.google/blog/towards-a-science-of-scaling-agent-systems-when-and-why-agent-systems-work/)
- MAST found failures in task definition, inter-agent alignment, and
  verification. Give each assignment a scope, output, and acceptance check.
  Have the parent check results before closing a group.
  [Why Do Multi-Agent LLM Systems Fail?](https://proceedings.neurips.cc/paper_files/paper/2025/hash/b1041e52d3be19f0a9bc491657488e4a-Abstract-Datasets_and_Benchmarks_Track.html)

## Designs to try

| Mechanism | Initial design |
| --- | --- |
| Tree claims | One writer per tree. Enforce claim ownership and the expected revision when committing a change. After reclaiming ownership, refuse writes from the previous holder. |
| Worker or resource permits | Add a configurable semaphore for worker slots when measured contention warrants one. Add named permits for shared scarce resources such as an integration environment. Waiting parents release worker slots. A resource with one permit gives exclusive access. [Argo synchronization](https://argoproj.github.io/argo-workflows/synchronization/) |
| Shared knowledge | Use Working Memory or existing project notes. Store findings as linked artifacts with their source, task ID, and verification status. Put common context on the parent. Assign one owner to reconcile and publish changes to shared conclusions. |
| Handoffs | Give the worker the objective, scope, expected artifact, and acceptance check. Return the artifact link, verification evidence, unresolved issues, and next action. Persist the handoff so a resumed parent can consume it. |
| Recovery | Use stable operation IDs for replayable mutations and keep a concise history of state changes. For an external action with uncertain outcome, check whether it happened before retrying. [Temporal durable execution](https://docs.temporal.io/durable-execution) and [activity idempotency](https://docs.temporal.io/activity-definition) |

Atomic renames of a tree and its revision sidecar are not atomic together:
journal the intended revision before replacing the tree, then reconcile using
the tree hash. Confirm the lock owner is inactive before clearing a stale lock;
PID checks are only meaningful within the same host and PID namespace.

Build the checks and single-writer path first. Prototype resource permits
once the dispatcher has real contention. Evaluate the existing Working Memory
links and handoffs before choosing a new storage system.

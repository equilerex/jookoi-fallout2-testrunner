---
name: jookoi-infrastructure-plan-work
description: "Use when implementing a multi-deliverable infrastructure plan across phases or sessions. Keep execution bounded, follow dependency and review gates, and maintain a usable handoff."
---

# Infrastructure plan work

Use this workflow for substantial infrastructure plans. Follow the repository's `AGENTS.md`, active work ledger, and central roadmap when present; this skill does not replace project-specific rules.

For portable practices (targeted source reading, live/desktop use, concise evidence, commits, and handoffs), see the repository's `docs/agent-workflow.md`. Keep project-specific setup and safety rules in repo instructions.

## Start with a work card

Read the current roadmap, active plan, and matching work item first. Continue from recorded status; do not repeat completed or reviewed deliveries. Use the architecture map or targeted symbol searches to locate code. Read only the relevant slices and reuse context already gathered in the session.

Keep this card current in the active plan:

```markdown
## Current work card
- Objective: <one outcome>
- Plan/phase: <active delivery>
- Next: <one concrete action>
- Stop: <acceptance evidence or blocker>
- Runtime: <no runtime, research question, or validation question>
```

## Execute one delivery at a time

1. Check prerequisites and existing code/docs before designing new layers. Prefer extending a working interface over duplicating it.
2. Keep scope tied to the active delivery. Research answers one named question; validation checks one stated behavior. Do not turn either into exploratory implementation or manual end-user walkthrough creation.
3. Before any stateful or live operation, record the question, expected evidence, decision it enables, input/profile provenance, allowed actions, finite budgets, and stop conditions. Use the project's supported APIs first. If failure yields no new fact, change the method before one targeted retry; do not repeat an unchanged frontier.
4. Add focused verification only when required by the delivery's acceptance gate or to cover a confirmed implementation gap. Do not run broad suites or live scenarios to justify a commit.
5. Review the delivery against its gate. Mark it complete only when its evidence supports the claim; record limitations as open gaps.
6. Update the active plan, central roadmap, and work ledger at state changes and handoffs. Commit coherent checkpoints before validation and phase transitions. For long work, checkpoint at each stable delivery and at least every 20 minutes.

## Progress and handoff

Progress is a completed artifact or a newly verified fact, not elapsed time, tool calls, or exploratory volume. If the next action is unclear, stop and resolve the dependency from existing plans and evidence. If blocked or repeating the same frontier, preserve evidence and update the work card rather than continuing blindly.

Before handing off, ensure the roadmap points to the active plan, completed deliveries are marked accurately, remaining work has a next action, and all material decisions and limitations are recorded in the repository's work ledger.

## Gotchas

- Approval to proceed does not mean every phase is complete; preserve review gates.
- A passing diagnostic from patched or prepared state does not prove an earned end-to-end route.
- Do not add a test, tool, or framework just because it could be useful. Tie it to a confirmed gap and acceptance criterion.
- A long-running activity without a new verified fact is a stall; report it and resume from a checkpoint.

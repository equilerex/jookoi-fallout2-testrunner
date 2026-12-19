# Agent workflow

Portable rules for multi-step repository work and live tools. Project commands and safety limits stay in `AGENTS.md` and applicable skills.

## Before acting

- Read repo instructions, central roadmap, active work item and plan. Reuse recorded evidence; do not repeat completed stages.
- Keep a short work card: objective, deliverable, next action, stop condition, and whether live execution is needed.
- Find architecture maps and symbol/section indexes first. Search before reading; inspect only source slices needed for the question.
- Treat supplied design notes as intent and hypotheses. Verify implementation details against authoritative local sources before turning them into requirements.

## Live tools and desktop control

- Prefer structured APIs/CLI. Use desktop interaction only for a specific observation/action the API cannot provide or named visual validation.
- Before live action, record the question, expected evidence, decision, input provenance, allowed actions, finite budgets and stop condition.
- Observe after meaningful state changes; filter routine telemetry and retain raw data only when evidence requires it. Do not manually traverse a large system to author a static spec when indexed data or automation can answer the question.
- If a run stalls or repeats state without new evidence, stop, record the blocker and adjust the method before retrying.

## Delivery and handoff

- Deliver a usable artifact or verified fact at each checkpoint. Keep plans and work ledgers current at scope changes, phase transitions and handoffs.
- Commit coherent WIP milestones before validation or phase transitions. Failed validation does not prevent a WIP commit; report what it proved and what remains open.
- Do not add broad tests or run end-to-end flows solely to justify a docs/planning commit. Verify the current delivery's acceptance gate only.
- Keep durable docs concise. Put portable rules here; project ownership, commands and safety constraints in `AGENTS.md`; progress in plans/items. Skills link here instead of duplicating generic rules.

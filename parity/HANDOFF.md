# Parity handoff (historical)

The previous full-suite handoff is retired. Owner scope: this runner operates CE fork builds only; do not launch sfall or require a second-engine result.

Existing evidence is already recorded: the CE fork's focused hook/metarule probes passed 17/17 in `../jookoi-fallout2-ce-forked/docs/SFALL_PARITY_TEST_RESULTS.md`; earlier CE-vs-CE batches are in `parity/RESULTS.md`. Check both before measuring again. Use `tools/parity.ts` only for a new CE build or a concrete target-mod issue that needs a CE engine probe. Never build the engine fork from this handoff.

# Retired: sfall-side test run

Owner scope decision (2026-12-17): do not run the original sfall engine from this test runner. The runner targets `jookoi-fallout2-ce-forked` only, and the CE fork's compatibility direction is one-way; reverse portability is out of scope.

This file replaces the old manual batch instructions. A previous out-of-scope attempt launched the prepared copy to its main menu but ran no tests. The recorded CE-only probe result is `../jookoi-fallout2-ce-forked/docs/SFALL_PARITY_TEST_RESULTS.md` (17/17); historical CE-vs-CE batches remain in `parity/RESULTS.md`.

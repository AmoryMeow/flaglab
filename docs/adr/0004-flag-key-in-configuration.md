---
status: accepted
date: 2026-11-23
---

# 0004 Flag key in the configuration

Issue: #8

Completes [0003 Evaluation semantics](0003-evaluation-semantics.md).

## Context and problem statement

A configuration maps flag keys to flags, and every flag also carries its own `key` (ADR 0001). ADR 0003 does not say what an engine does when the two differ, for example when `flags["checkout"]` holds a flag whose `key` is `new-checkout`. The server never publishes such a configuration on purpose, but SDKs validate only the envelope, so an engine can meet one. Today the TypeScript engine evaluates the flag under the map key, and the `contracts` schemas accept the configuration.

## Decision drivers

- Every SDK and the server return the same result.
- A flag has one identity: evaluation results, exposures and the audit log name the same flag.

## Considered options

- The flag is malformed.
- The map key wins, and the flag's `key` is ignored.
- The flag's `key` wins, and flags are looked up by their own `key`.

## Decision outcome

**A flag whose `key` differs from its key in `flags` is malformed.** Ignoring either key leaves a flag that is evaluated under one name and reports another to exposures and the inspector. Looking flags up by their own `key` makes the result for one flag depend on every other flag, and lets two flags claim the same key. A mismatch only comes from broken data, so failing visibly costs nothing in practice.

- In `evaluate()`, step 4 of the order of checks in ADR 0003 also covers the key: a mismatch gives `MALFORMED_FLAG`. It comes after the `minFormatVersion` check, so a flag of a newer format with a mismatched key still gives `UNSUPPORTED_FLAG_FORMAT`.
- The keys must be equal strings; nothing is trimmed, case-folded or normalised.
- `evaluateFlag(flag, context)` receives no map key and does not make this check.
- The `contracts` configuration schema rejects such a configuration, so the server cannot publish one. As in the engine, a flag with a higher `minFormatVersion` is checked only for that field, so its `key` is not compared.

## Consequences

- Good: a flag has one name everywhere, and a mismatch fails the same way in every SDK and for every user.
- Bad: the check depends on the map key, so it stays outside the whole-flag check and its per-flag cache; code that takes a flag out of a configuration and passes it to `evaluateFlag()` must compare the keys itself.

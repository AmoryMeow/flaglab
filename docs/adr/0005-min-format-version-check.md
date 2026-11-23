---
status: accepted
date: 2026-11-23
---

# 0005 Checking a flag's minFormatVersion

Issue: #8

Completes [0003 Evaluation semantics](0003-evaluation-semantics.md).

## Context and problem statement

Step 3 of the order of checks in ADR 0003 gives `UNSUPPORTED_FLAG_FORMAT` when a flag's `minFormatVersion` is above the supported version, and step 4 makes a flag malformed unless `minFormatVersion` is an integer from 1. Read literally, a `minFormatVersion` of 1.5 is above version 1 and stops at step 3, while 0.5 reaches step 4 and gives `MALFORMED_FLAG`. Two values that are equally invalid would give different reasons, and the frozen fixtures of format version 1 would make every SDK reproduce that difference.

## Decision drivers

- Every SDK and the server return the same result, without having to copy an accident of wording.
- A value that can never be a format version is broken data, whatever its size.

## Considered options

- Compare first: any number above the supported version gives `UNSUPPORTED_FLAG_FORMAT`.
- Check first: a `minFormatVersion` that is not an integer from 1 gives `MALFORMED_FLAG`, and only a valid one is compared with the supported version.

## Decision outcome

**Check first.** A `minFormatVersion` that is not an integer from 1 always gives `MALFORMED_FLAG`; only an integer is compared with the supported version in step 3. Comparing first makes the reason depend on which side of the supported version a broken value falls, and that boundary moves with every format version.

- A flag whose `minFormatVersion` is missing, not a number, not an integer or below 1 gives `MALFORMED_FLAG`, as before, except a non-integer above the supported version, which gave `UNSUPPORTED_FLAG_FORMAT`.
- An integer above the supported version still gives `UNSUPPORTED_FLAG_FORMAT`, and the rest of such a flag is still not checked (ADR 0003); its `key` is not compared either (ADR 0004).
- The same notion of an integer holds for every integer field of the format: `formatVersion`, `minFormatVersion` and the weights of a rollout. An integer is a number with no fractional part, whatever its JSON notation: `2.0` and `2e0` are 2. SDKs whose JSON parser keeps the notation must not tell them apart.
- The `contracts` schemas already reject every such value, so the server never publishes one, and `parseEnvelope()` refuses a configuration that holds one.

## Consequences

- Good: one reason for every invalid `minFormatVersion`, in every SDK and for every supported version.
- Bad: none expected; the change affects only flags the server can never publish.

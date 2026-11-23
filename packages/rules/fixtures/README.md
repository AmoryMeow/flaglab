# Fixtures

Language-neutral test data for flag evaluation. An SDK in any language, and the server, run these files to show that they evaluate flags exactly as `@flaglab/rules` does.

## Bucketing: `bucketing.json`

Known-answer vectors for the bucketing algorithm of [ADR 0002](../../../docs/adr/0002-bucketing-algorithm.md):

- `hashVectors`: the MurmurHash3 x86 32-bit hash, seed 0, of the UTF-8 bytes of `input`;
- `bucketVectors`: the bucket of `subjectId` for `salt`, with the hash of `salt:subjectId`, so an implementation can tell whether it diverges in hashing or in the final step.

For each hash vector, hash `input` and compare the result with `hash`; for each bucket vector, hash `salt:subjectId` and compare the result with `hash`, then the bucket with `bucket`. The vectors were computed with the reference implementations listed in `sources`.

## Evaluation: `evaluation-vN.json`

Each file is complete for one supported format version: an SDK that supports format version N runs `evaluation-vN.json` and no other. The files of earlier versions never change; each is the frozen specification of evaluation for its version. A new format version adds a new file, which starts as a copy of the previous one.

A file holds named `configurations` and a list of `cases`. For each case, take the configuration it names, evaluate the flag `flagKey` for `context` as [ADR 0003](../../../docs/adr/0003-evaluation-semantics.md), [ADR 0004](../../../docs/adr/0004-flag-key-in-configuration.md) and [ADR 0005](../../../docs/adr/0005-min-format-version-check.md) specify, and compare the whole result with `expected`:

- `reason`: the reason's name;
- `variant`: the served variant's `key` and `value`, and nothing else;
- `ruleId`: the matched rule's `id`;
- `bucket`: the subject's bucket in a rollout.

A field that does not apply is absent, never `null`.

Cases with a newer `formatVersion` in their configuration test the engine's guard. An SDK client refuses such a configuration when it arrives and keeps the last one it understood, so run these cases against the evaluation function, not the client. The same holds for configurations with a flag that is not an object or whose `minFormatVersion` is not an integer from 1, which `parseEnvelope()` refuses.

Every bucket in a case is also listed in `bucketVectors` of `bucketing.json`, and a test checks this. A case that buckets a new salt and subject first adds them there, with the hash computed by the reference implementations.

### The format

[`evaluation.schema.json`](evaluation.schema.json) describes the format in JSON Schema (draft 2020-12). It is generated from the Zod schema in [`tests/evaluation-fixtures.ts`](../../../tests/evaluation-fixtures.ts), and a test fails when the committed file is out of date. After changing the Zod schema, regenerate the file with:

```sh
npx vitest run --project root tests/evaluation-fixtures.test.ts -u
```

### What stays in the TypeScript tests

JSON cannot carry some inputs, so only the tests of `@flaglab/rules` cover them: `undefined` values, non-finite numbers (`NaN`, `Infinity`), strings with lone surrogates (many JSON parsers reject them), and contexts without a prototype.

---
status: accepted
date: 2026-11-23
---

# 0003 Evaluation semantics

Issue: #7

## Context and problem statement

Evaluation is frozen per version: for the same configuration and context, every SDK and the server must return the same variant for the same reason. The configuration format (ADR 0001) and the bucketing algorithm (ADR 0002) are specified; what an engine does with them is not. SDKs validate only the envelope of a configuration, so an engine also meets flag bodies nobody has validated. This record specifies evaluation precisely enough for an SDK in another language, and completes ADR 0002 on what counts as a missing bucketing key.

## Decision drivers

- Identical results, including for malformed data and contexts of unexpected types.
- No exceptions: a feature flag must never crash the application that reads it.
- One place where every SDK's behaviour is written down, so differences are bugs rather than interpretations.

## Considered options

- **A malformed flag**
  - Check the whole flag before evaluating it, and return a dedicated reason for every context.
  - Check only what evaluation touches, so a malformed rule that never matches is harmless.
  - Serve the off variant.
- **A missing attribute**
  - `null` and `undefined` count as missing.
  - `null` is a value of the wrong type.

## Decision outcome

**The whole flag is checked first, and `null` counts as missing.** Checking only what evaluation touches makes the result depend on the context: the same broken flag works for one user and fails for another, and SDKs that evaluate rules in a slightly different way disagree on which users see the failure. Serving the off variant is impossible when the off variant itself is what is broken. Contexts built in Python, Java or Go carry `null` for absent values, so treating it as missing gives the same result as leaving the attribute out.

### Order of checks

`evaluate(config, flagKey, context)` runs these checks in order; the first that applies decides the result.

| Step | Condition                                                          | Reason                       | Variant             |
| ---- | ------------------------------------------------------------------ | ---------------------------- | ------------------- |
| 1    | the configuration's `formatVersion` is above the supported version | `UNSUPPORTED_FORMAT_VERSION` | none                |
| 2    | `flagKey` is not an own property of `flags`                        | `FLAG_NOT_FOUND`             | none                |
| 3    | the flag's `minFormatVersion` is above the supported version       | `UNSUPPORTED_FLAG_FORMAT`    | none                |
| 4    | the flag is malformed (see below)                                  | `MALFORMED_FLAG`             | none                |
| 5    | `enabled` is false                                                 | `FLAG_DISABLED`              | off variant         |
| 6    | the first rule whose condition matches, in order                   | `RULE_MATCH`                 | its outcome         |
| 7    | no rule matches                                                    | `NO_RULE_MATCH`              | the default outcome |

- A condition with no checks matches every context.
- A matched rule ends evaluation. If its outcome is a rollout and the bucketing key is missing, the result is the off variant with `MISSING_BUCKETING_KEY`, and later rules are not tried. The same applies to a default outcome that is a rollout.
- For the four reasons without a variant, SDKs return the default passed by the calling code. Step 1 is a guard: SDKs refuse a configuration with a newer `formatVersion` when it arrives (`parseEnvelope()`, ADR 0001) and never store it.
- `evaluateFlag(flag, context)` runs steps 4 to 7 for one flag, for example a draft that is not part of any configuration.

### The result

| Reason                       | Variant (key and value) | Rule `id`                     | Bucket                      |
| ---------------------------- | ----------------------- | ----------------------------- | --------------------------- |
| `FLAG_DISABLED`              | the off variant         | —                             | —                           |
| `RULE_MATCH`                 | the rule's outcome      | the rule's                    | if the outcome is a rollout |
| `NO_RULE_MATCH`              | the default outcome     | —                             | if the outcome is a rollout |
| `MISSING_BUCKETING_KEY`      | the off variant         | the rule's, if a rule matched | —                           |
| `FLAG_NOT_FOUND`             | —                       | —                             | —                           |
| `UNSUPPORTED_FLAG_FORMAT`    | —                       | —                             | —                           |
| `UNSUPPORTED_FORMAT_VERSION` | —                       | —                             | —                           |
| `MALFORMED_FLAG`             | —                       | —                             | —                           |

A reason's string value is its name, so the values above are what fixtures and logs contain. New reasons may be added in a minor version, for example for experiments or segments; a caller that meets an unknown reason without a variant uses the calling-code default.

### Missing values

- **An attribute** is missing when the context has no own property with that name, or its value is `null` or `undefined`. A missing attribute makes `not exists` true and every other check false, `exists` included. An empty string is present.
- **A bucketing key** is missing when the attribute is missing, its value is not a string, or it is an empty string. A numeric identifier counts as missing, because languages turn numbers into strings differently; callers pass `String(user.id)`. A value of spaces only is not missing: identifiers are never trimmed (ADR 0002).
- Attributes and flag keys are read as own properties only, so names such as `constructor`, `toString` or `hasOwnProperty` never find members of `Object.prototype`, and a context without a prototype works.

### Types

Values are never coerced, and a check on an attribute of the wrong type does not match; it never throws.

| Operator              | Matches when the attribute is                     |
| --------------------- | ------------------------------------------------- |
| equals                | of the value's type and equal to it               |
| not equals            | of the value's type and different from it         |
| in                    | of the list's element type and in the list        |
| not in                | of the list's element type and not in the list    |
| contains, starts with | a string that contains, or starts with, the value |
| `<`, `<=`, `>`, `>=`  | a number that compares as stated with the value   |
| has                   | a list of strings that contains the value         |
| has any               | a list of strings that contains one of the values |
| exists                | present                                           |
| not exists            | missing                                           |

- A wrong type makes `not equals` and `not in` false too: `country: 5` does not match `not equals "DE"`.
- Booleans are not numbers: `true` does not equal `1`.
- A list with any element that is not a string has the wrong type for `has` and `has any`.
- Strings are compared code unit by code unit, without Unicode normalisation or case folding.
- Numbers compare as IEEE 754 doubles, as in every language: `NaN` matches no comparison and no equality.

### Malformed flags

A flag is malformed when it is not an object, or when any of the following is false. Fields not listed here are ignored, as unknown fields are everywhere in the format.

- **Flag:** `key` and `offVariant` match the key format of ADR 0001 (at most 64 characters, not `constructor` or `prototype`); `type` is `boolean` or `string`; `salt` is a non-empty string; `enabled` is a boolean; `minFormatVersion` is an integer from 1; `rules` is a list.
- **Variants:** a list of objects with a `key` in the key format and a `value` of the flag's type; keys are unique; values are unique; a boolean flag has exactly two variants, with the values `true` and `false`; a string flag has at least two. `offVariant` is a declared variant key.
- **Rules:** objects with a non-empty string `id`, unique within the flag, a `condition` that is a list of checks, and an `outcome`.
- **Checks:** objects with an `attribute` in the attribute name format of ADR 0001 and a known `operator`. The `value` of equals and not equals is a string, a finite number or a boolean; of in and not in, a non-empty list of strings or a non-empty list of finite numbers; of contains and starts with, a non-empty string; of the comparisons, a finite number; of has, a string; of has any, a non-empty list of strings. Exists and not exists ignore any value.
- **Outcomes**, in every rule and in `defaultOutcome`: a fixed outcome has a `variant` that is a declared key. A rollout has a known `bucketingKey`, an optional non-empty string `salt`, and a non-empty list of `splits` whose `variant` is a declared key, each at most once, and whose `weight` is an integer from 0 to 10000; the weights sum to 10000.

This is exactly what the `contracts` schemas reject for a flag; a test checks that the engine and the schemas agree on every case in their tests.

## Consequences

- Good: every SDK returns the same result for every configuration and context, broken ones included.
- Good: a broken flag fails the same way for every user, which makes it visible instead of intermittent.
- Bad: the check of a whole flag costs time on every evaluation unless it is cached; the TypeScript engine caches it per flag object.
- Bad: the list of malformed cases must stay in step with the format; a change to one is a change to the other.

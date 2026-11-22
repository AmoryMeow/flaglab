---
status: accepted
date: 2026-11-22
---

# 0001 Flag configuration format

Issue: #5

## Context and problem statement

SDKs evaluate flags locally from a configuration the server publishes for one environment. The same configuration is read by the server, the admin and SDKs in other languages, and older SDKs keep running long after the format changes. The format is therefore a public contract: it must be defined in one place, validated at every boundary, and able to grow without breaking SDKs that are already deployed.

## Decision drivers

- One definition of the format for the server, the admin and every SDK.
- `rules` runs on servers, in browsers and in React Native and has no runtime dependencies.
- New operators, outcome kinds and flag types will be added; an older SDK must keep evaluating every flag it understands.
- The configuration served to client keys is public: anything in it can be read in a browser.
- Results must be identical in every SDK and on the server.

## Considered options

- **Where the definition lives**
  - Types in `rules`, Zod schemas in `contracts`, checked against each other by the compiler.
  - Zod schemas only, with types inferred from them (`z.infer`).
  - JSON Schema as the source, with generated types and validators.
- **How the format evolves**
  - One version for the whole configuration.
  - The SDK sends the highest version it supports, and the server serves an older format while possible.
  - One version counter, with a per-flag minimum version.

## Decision outcome

### Types in `rules`, schemas in `contracts`

The TypeScript types live in `rules`; the Zod schemas live in `contracts`, which imports the types with `import type` only. Every schema is declared with `satisfies z.ZodType<Type>`, and type tests check in both directions that the schema's output equals the type, because `satisfies` alone accepts a schema that is narrower than the type or misses an optional field.

Inferring types from Zod would make `rules` depend on `zod` at runtime. JSON Schema would add a code generation step and a second language for the same model. The cost of the chosen option is writing the model twice; the compiler catches every divergence.

### The model

```json
{
  "formatVersion": 1,
  "flags": {
    "new-checkout": {
      "minFormatVersion": 1,
      "type": "boolean",
      "variants": [
        { "key": "on", "value": true },
        { "key": "off", "value": false }
      ],
      "offVariant": "off",
      "salt": "a1b2c3",
      "enabled": true,
      "rules": [
        {
          "id": "r_7f3k",
          "condition": [
            { "attribute": "country", "operator": "in", "value": ["DE", "FR"] },
            { "attribute": "roles", "operator": "has", "value": "beta" }
          ],
          "outcome": { "variant": "on" }
        }
      ],
      "defaultOutcome": {
        "bucketingKey": "userId",
        "rollout": [
          { "variant": "on", "weight": 1000 },
          { "variant": "off", "weight": 9000 }
        ]
      }
    }
  }
}
```

The example shows the shape; the exact field names are defined by the types in `rules`.

- **Flag:** key, type (`boolean` or `string`), variants, off variant and salt. Flag and variant keys match `^[a-z0-9]+(?:[-_.][a-z0-9]+)*$`, are at most 64 characters long and are neither `constructor` nor `prototype`.
- **Variants:** `{ key, value }`. A boolean flag has exactly two variants, with the values `true` and `false`; a string flag has two or more, with distinct values. Rules refer to variants by key, so a value can change without touching the rules.
- **Off variant and default outcome.** The off variant, any declared variant, is served when the flag is disabled, including by the kill switch. The default outcome, a fixed variant or a rollout, applies in each environment when no rule matches. These replace a single "default variant", which could not express "10% of everyone else" and conflated "turned off" with "not targeted".
- **Rules:** evaluated in order, the first match wins. Each rule has an opaque `id` assigned by the server that survives reordering, so the inspector, diffs and exposures can refer to it.
- **Conditions:** a list of checks that must all match; an empty list matches every context. Each operator takes its own kind of value:

  | Operator              | Value                                    | Attribute type  |
  | --------------------- | ---------------------------------------- | --------------- |
  | equals, not equals    | string, number or boolean                | the same type   |
  | in, not in            | non-empty list of strings, or of numbers | string, number  |
  | contains, starts with | non-empty string, case-sensitive         | string          |
  | `<`, `<=`, `>`, `>=`  | number                                   | number          |
  | has                   | string                                   | list of strings |
  | has any               | non-empty list of strings                | list of strings |
  | exists, not exists    | none                                     | any             |

  Numbers are finite and values are never coerced: `"5"` does not equal `5`. A check on an attribute of the wrong type does not match; it never throws. When the attribute is missing, `not exists` is true and every other check is false.

- **Attribute names** match `^[A-Za-z][A-Za-z0-9_-]*$`, are at most 64 characters long and are neither `constructor` nor `prototype`. The dot is reserved for a future syntax for nested attributes (`address.country`).
- **Rollouts** are an ordered list of `{ variant, weight }` in integer basis points that sum to 10000; the order defines the bucket ranges, so reordering would move subjects between variants. A weight may be 0, and each variant appears at most once. A rollout names its bucketing key (`userId`, `accountId` or `deviceId`) and may carry its own salt, which replaces the flag salt; experiments will use it so that a new experiment on the same flag does not repeat the previous split. When the bucketing key is missing from the context, the off variant is served.
- **Context:** `userId`, `accountId` and `deviceId` are strings; other attributes are strings, numbers, booleans or lists of strings.

### What the SDK configuration contains

The configuration for one environment is `{ formatVersion, flags }`, with `flags` keyed by flag key. It carries only what evaluation needs. Names, descriptions, owners, groups and tags stay on the server, because the configuration served to client keys is public. The kill switch has no field of its own: a killed flag is `enabled: false`. An archived flag is absent, and SDKs return the default passed by the calling code with `FLAG_NOT_FOUND`.

### Format versions

One counter, `FORMAT_VERSION`, exported by `rules`, goes up with every change to the format. It is used at two levels:

- **The configuration's `formatVersion`** is the version at which the envelope (the top-level structure) last changed. An SDK that receives a newer one does not evaluate anything from it: it keeps the last configuration it understood, or the defaults from code if there is none, and logs a warning.
- **A flag's `minFormatVersion`** is the lowest version that can evaluate that flag in that environment, computed by the server from the features the flag uses. It may be above `formatVersion`. An SDK that supports a lower version skips only that flag, with the reason `UNSUPPORTED_FLAG_FORMAT`, and evaluates the others.

A change to the envelope raises `formatVersion`. A new operator, outcome kind, flag type or field that changes evaluation raises `minFormatVersion` for the flags that use it. A field that does not change evaluation raises neither: schemas drop unknown fields instead of rejecting them, so older SDKs ignore it.

SDKs accept every `formatVersion` up to the one they were built with. Supporting older envelopes is free, because an envelope change is the only thing that raises `formatVersion`, and the server always serves the current envelope.

The option of SDKs announcing their highest supported version was rejected: the server would need to serve several formats, and SDKs that shipped without the announcement could never benefit. A single version for the whole configuration was rejected because one flag using a new operator would freeze every flag in older SDKs.

### Validation

The server validates the configuration in full before publishing. An SDK may validate only the envelope, a separate schema written with `zod/mini`, to keep its bundle small: it reads `formatVersion` and each flag's `minFormatVersion`, so it can tell a newer format from an invalid configuration. Limits on the number of rules, checks and list items are server policy enforced at publish time, not part of the format.

## Consequences

- Good: one definition, checked by the compiler, for every TypeScript consumer.
- Good: new operators and flag types reach new SDKs without freezing flags in old ones.
- Good: client keys see only what evaluation needs.
- Bad: the model is written twice, as types and as schemas, and the two-way type tests must be kept for every schema.
- Bad: the server must compute `minFormatVersion` for every flag when it builds a configuration.
- Neutral: SDKs in other languages implement the format from this record and the shared evaluation fixtures, not from the TypeScript types.

# @flaglab/rules

The flag configuration format and, as it grows, the rule evaluation that every Flaglab SDK and the server share. It has no runtime dependencies and runs on servers, in browsers and in React Native.

The format and the reasons behind it are described in [ADR 0001](../../docs/adr/0001-flag-configuration-format.md).

## What it exports

- Types of the configuration an SDK receives for one environment: `EnvironmentConfig`, `FlagConfig`, `UnsupportedFlagConfig`, and the parts they are made of (`FlagDefinition`, `EnvironmentState`, `Rule`, `Check`, `Outcome`, `Context` and others).
- `FORMAT_VERSION`, the current version of the format.
- `bucket(salt, subjectId)`, the bucket from 0 to 9999 of a subject in a rollout, with `BUCKET_COUNT` and `BUCKETING_ALGORITHM`. The algorithm is specified in [ADR 0002](../../docs/adr/0002-bucketing-algorithm.md); SDKs in other languages check their implementation against the vectors in [`fixtures/bucketing.json`](fixtures/bucketing.json).
- `minFormatVersion(flag, state)`, the lowest format version that can evaluate a flag in one environment. The server stores it in each flag of the configuration, so an older SDK skips only the flags it cannot evaluate.

## Evaluation

`evaluate(config, flagKey, context)` evaluates one flag of an environment's configuration and returns a result with a `reason`; `evaluateFlag(flag, context)` does the same for a flag outside any configuration, such as a draft. The full semantics are in [ADR 0003](../../docs/adr/0003-evaluation-semantics.md); a flag whose `key` differs from its key in the configuration is malformed ([ADR 0004](../../docs/adr/0004-flag-key-in-configuration.md)), and so is one whose `minFormatVersion` is not an integer from 1, whatever its value ([ADR 0005](../../docs/adr/0005-min-format-version-check.md)). SDKs in other languages check their evaluation against the shared cases in [`fixtures`](fixtures/README.md).

```ts
import { evaluate } from '@flaglab/rules';

const result = evaluate(config, 'new-checkout', { userId: String(user.id), country: 'DE' });
const enabled = 'variant' in result ? result.variant.value : false; // false: the default in your code
```

| Reason                       | Variant             | Also                             |
| ---------------------------- | ------------------- | -------------------------------- |
| `RULE_MATCH`                 | the rule's outcome  | `ruleId`; `bucket` for a rollout |
| `NO_RULE_MATCH`              | the default outcome | `bucket` for a rollout           |
| `FLAG_DISABLED`              | the off variant     |                                  |
| `MISSING_BUCKETING_KEY`      | the off variant     | `ruleId` when a rule matched     |
| `FLAG_NOT_FOUND`             | —                   |                                  |
| `UNSUPPORTED_FLAG_FORMAT`    | —                   |                                  |
| `UNSUPPORTED_FORMAT_VERSION` | —                   |                                  |
| `MALFORMED_FLAG`             | —                   |                                  |

When there is no variant, use the default from your own code. New reasons may be added in a minor version, so do not treat the list as complete.

**Pass identifiers as strings.** A rollout buckets subjects by `userId`, `accountId` or `deviceId`. A value that is not a string, an empty string or `null` counts as missing and serves the off variant, so pass `String(user.id)` rather than a number. A value is never trimmed.

## Conditions

A rule's condition is a list of checks on context attributes; all of them must match. How each check behaves is specified in [ADR 0003](../../docs/adr/0003-evaluation-semantics.md):

- An attribute that is absent, `null` or `undefined` is missing. A missing attribute satisfies `notExists` and no other check, `exists` included. An empty string is present.
- Values are never coerced. An attribute of the wrong type satisfies no check, so `notEquals` and `notIn` are false too: `country: 5` does not match `notEquals "DE"`. Booleans are not numbers.
- `has` and `hasAny` need a list of strings; a list with any other element has the wrong type.
- Strings are compared as they are: no trimming, normalisation or case folding.
- Attributes are read as own properties, so a context without a `toString` attribute never matches one.

## Example

```ts
import type { EnvironmentState, FlagDefinition } from '@flaglab/rules';
import { minFormatVersion } from '@flaglab/rules';

const flag: FlagDefinition = {
  key: 'new-checkout',
  type: 'boolean',
  variants: [
    { key: 'on', value: true },
    { key: 'off', value: false },
  ],
  offVariant: 'off',
  salt: 'a1b2c3',
};

const production: EnvironmentState = {
  enabled: true,
  rules: [
    {
      id: 'r_7f3k',
      condition: [{ attribute: 'country', operator: 'in', value: ['DE', 'FR'] }],
      outcome: { kind: 'variant', variant: 'on' },
    },
  ],
  defaultOutcome: {
    kind: 'rollout',
    bucketingKey: 'userId',
    splits: [
      { variant: 'on', weight: 1000 },
      { variant: 'off', weight: 9000 },
    ],
  },
};

minFormatVersion(flag, production); // 1
```

Validation of untrusted configurations lives in `@flaglab/contracts`.

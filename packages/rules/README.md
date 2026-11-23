# @flaglab/rules

The flag configuration format and, as it grows, the rule evaluation that every Flaglab SDK and the server share. It has no runtime dependencies and runs on servers, in browsers and in React Native.

The format and the reasons behind it are described in [ADR 0001](../../docs/adr/0001-flag-configuration-format.md).

## What it exports

- Types of the configuration an SDK receives for one environment: `EnvironmentConfig`, `FlagConfig`, `UnsupportedFlagConfig`, and the parts they are made of (`FlagDefinition`, `EnvironmentState`, `Rule`, `Check`, `Outcome`, `Context` and others).
- `FORMAT_VERSION`, the current version of the format.
- `bucket(salt, subjectId)`, the bucket from 0 to 9999 of a subject in a rollout, with `BUCKET_COUNT` and `BUCKETING_ALGORITHM`. The algorithm is specified in [ADR 0002](../../docs/adr/0002-bucketing-algorithm.md); SDKs in other languages check their implementation against the vectors in [`fixtures/bucketing.json`](fixtures/bucketing.json).
- `minFormatVersion(flag, state)`, the lowest format version that can evaluate a flag in one environment. The server stores it in each flag of the configuration, so an older SDK skips only the flags it cannot evaluate.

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

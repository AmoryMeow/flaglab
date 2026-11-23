# @flaglab/contracts

Zod schemas for the data Flaglab exchanges: the flag configuration an SDK receives, and later the API. The schemas are checked against the types in `@flaglab/rules`, so the two cannot drift apart. It depends only on `zod` and runs on servers, in browsers and in React Native.

The configuration format is described in [ADR 0001](../../docs/adr/0001-flag-configuration-format.md).

## What it exports

- `environmentConfigSchema`: the configuration of one environment. A flag that needs a newer format version than this package supports is accepted with only `minFormatVersion` checked, so an SDK can skip it and evaluate the others.
- `flagConfigSchema`, `flagDefinitionSchema`, `environmentStateSchema`: one flag as an SDK receives it, its environment-independent definition, and its state in one environment.
- `checkSchema`, `conditionSchema`, `outcomeSchema`, `keySchema`, `attributeNameSchema`: the parts.
- `FORMAT_VERSION`: the highest format version these schemas accept.

Unknown fields are dropped rather than rejected, so a field added in a later version does not make older SDKs reject the configuration.

## Example

```ts
import { environmentConfigSchema } from '@flaglab/contracts';

const result = environmentConfigSchema.safeParse(JSON.parse(body));
if (!result.success) {
  // `result.error.issues` points at the field, for example ['flags', 'new-checkout', 'offVariant'].
}
```

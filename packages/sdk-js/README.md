# @flaglab/sdk-js

The JavaScript SDK for Flaglab. It keeps the flag configuration of one environment in memory, evaluates flags locally with `@flaglab/rules`, and receives changes over a server-sent event stream within seconds. It runs in browsers and on servers, and reads never wait for the network.

## In a browser

One client represents one user. Create it with a client key, which may be shipped to browsers:

```ts
import { createClient } from '@flaglab/sdk-js';

const flags = createClient({
  key: 'flaglab_client_…',
  baseUrl: 'https://flags.example.com',
  context: { userId: String(user.id), country: 'DE' },
});

await flags.ready();

if (flags.getValue('new-checkout', false)) {
  showNewCheckout();
}

flags.onChange(() => render());
flags.setContext({ userId: String(otherUser.id) }); // no request: flags are evaluated locally
```

`ready()` never rejects: it resolves once the first configuration request is answered, fails or takes longer than 10 s, or the client is closed. Until a configuration is applied, every read returns the default from your code.

## On a server

One client with a server key serves every user. Pass each user's context with the read instead of setting it on the client:

```ts
const serverKey = process.env['FLAGLAB_SERVER_KEY'];
if (serverKey === undefined) throw new Error('FLAGLAB_SERVER_KEY is not set');

const flags = createClient({
  key: serverKey,
  baseUrl: 'https://flags.example.com',
});
await flags.ready();

app.get('/checkout', (request, response) => {
  const context = { userId: String(request.user.id), plan: request.user.plan };
  const variant = flags.getValue('checkout-layout', 'classic', context);
  // …
});
```

A server key is refused when a browser sends it.

## In React

`@flaglab/sdk-js/react` binds a client to React 18 or 19. `react` is an optional peer dependency: an application that does not import this entry point does not need React.

```tsx
import { createClient } from '@flaglab/sdk-js';
import { FlaglabProvider, useFlag } from '@flaglab/sdk-js/react';

const flags = createClient({ key: 'flaglab_client_…', baseUrl: 'https://flags.example.com' });

function App() {
  return (
    <FlaglabProvider client={flags}>
      <Checkout />
    </FlaglabProvider>
  );
}

function Checkout() {
  const newCheckout = useFlag('new-checkout', false);
  return newCheckout ? <NewCheckout /> : <OldCheckout />;
}
```

- `useFlag(flagKey, defaultValue, context?)` returns what `getValue()` returns and re-renders the component when that value changes, after a new configuration or `setContext()`. A change to other flags does not re-render it.
- The provider neither creates nor closes the client: create it once, outside components, and call `close()` when the application no longer needs it.
- A server render returns the default; the client's value appears after hydration.
- `useFlag` outside a `FlaglabProvider` throws.

## Reading flags

- `getValue(flagKey, defaultValue, context?)` returns the flag's value, of the type of the default.
- `getDetails(flagKey, defaultValue, context?)` returns `{ value, reason, variant?, ruleId?, bucket? }`. `variant` is the key of the served variant, `ruleId` the rule that matched, and `bucket`, from 0 to 9999, the user's bucket when a rollout decided.

Reads never throw. They return the default when the flag cannot serve a value:

| `reason`                                    | When                                                                         |
| ------------------------------------------- | ---------------------------------------------------------------------------- |
| `NO_CONFIGURATION`                          | No configuration has been applied yet, or the only one received was refused. |
| `TYPE_MISMATCH`                             | The flag serves a value of another type than the default.                    |
| `FLAG_NOT_FOUND`                            | The flag is not in the configuration, for example because it is archived.    |
| `MALFORMED_FLAG`, `UNSUPPORTED_FLAG_FORMAT` | The flag cannot be evaluated by this SDK version.                            |

Otherwise the reason is `RULE_MATCH`, `NO_RULE_MATCH`, `FLAG_DISABLED` or `MISSING_BUCKETING_KEY` and the value is the served variant's.

Pass identifiers as strings, such as `String(user.id)`. A rollout buckets users by `userId`, `accountId` or `deviceId`, and one that is not a non-empty string counts as missing: the user then gets the flag's off variant with reason `MISSING_BUCKETING_KEY`.

## Updates

The client holds one stream open and applies every newer configuration the server sends. When the stream drops, it reconnects with a random delay that grows up to 30 s, and fetches the configuration meanwhile, so it stays current while the stream is unavailable. In a browser, when the tab becomes visible again or the network comes back while the stream is down, it reconnects without waiting out that delay.

A revoked or rotated key stops updates for good: the client logs one error and keeps answering from the last configuration it had. Create the client again with a new key to receive updates. `close()` also stops updates and aborts requests in flight.

## Client keys make flags public

Everything a client key can read is public: anyone can take the key from your page and read every flag of the environment, with its rules and the values in them ([ADR 0007](../../docs/adr/0007-public-client-configuration.md)). Do not put personal data, such as e-mail addresses, or secrets in flags, rules or variant values. A flag that must stay private belongs in a separate project that has no client keys.

## Logging

The SDK logs to the console: a warning when the stream or configuration requests start failing or a configuration in a newer format arrives, and an error when the key is refused, a configuration is invalid or an `onChange` listener throws. Its messages never contain the key, the context or flag values, except what an error thrown by your listener carries; the context never leaves the client.

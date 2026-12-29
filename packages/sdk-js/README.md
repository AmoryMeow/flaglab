# @flaglab/sdk-js

The JavaScript SDK for Flaglab: it keeps the flag configuration of one environment, evaluates flags locally with `@flaglab/rules`, and receives updates over a server-sent event stream. It runs in browsers and on servers.

It is being built in #18: `createClient()` loads the configuration, keeps it up to date over the stream and reads flags.

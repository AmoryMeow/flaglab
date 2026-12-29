---
'@flaglab/contracts': patch
'@flaglab/server': patch
---

Add `GET /api/v1/sdk/config`: with a client or server key, it answers the published configuration of the key's environment, `{ formatVersion, revision, flags }`, without archived flags. The response has an `ETag`, and a request whose `If-None-Match` names the current configuration is answered `304`. The configuration a client key receives is public (ADR 0007). `@flaglab/contracts` exports `sdkConfigSchema`, and `parseEnvelope()` returns the `revision` of a payload.

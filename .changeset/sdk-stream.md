---
'@flaglab/server': patch
---

Add `GET /api/v1/sdk/stream`: server-sent events that deliver every newer configuration of the key's environment as a `config` event, the payload of `GET /api/v1/sdk/config` with its `revision` as the event ID. The headers are sent once the instance hears announcements for the environment; fetch the configuration then. A comment is sent every 15 seconds. A stream that cannot subscribe, or one above `SDK_STREAM_LIMIT` open streams per instance (default 10000), is answered `503 STREAM_UNAVAILABLE` with `Retry-After`. Each instance rechecks the revisions of its open environments every 30 seconds and after its Redis subscriber reconnects, so a lost announcement only delays an update. A configuration read the database does not answer within 10 seconds is retried on the next announcement or recheck. Closing the server ends its streams.

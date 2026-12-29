---
status: accepted
date: 2026-12-29
---

# 0008 Real-time configuration delivery

Issue: #17

## Context and problem statement

SDKs load the configuration of their environment from `GET /api/v1/sdk/config` (ADR 0007). After a publish they must receive the new configuration within a second, also when the publish happened on another server instance. Browsers' `EventSource` cannot send an `Authorization` header, client keys are public, and pub/sub between instances keeps no messages. How does a change reach a connected SDK, and how does an SDK recover what it missed?

## Decision drivers

- A kill switch must reach every connected SDK quickly, and a lost message may delay it but never lose it.
- API keys must not appear in URLs, which end up in logs, proxies and browser history.
- Several instances behind a load balancer, with no state shared between them except PostgreSQL and Redis.
- Works through ordinary HTTP proxies and in browsers on other origins.

## Considered options

Transport:

- Server-sent events read over `fetch` with `Authorization: Bearer <key>`.
- `EventSource` with the key in the query string.
- `EventSource` with a short-lived token from a separate exchange request.
- WebSockets.

Resume after a reconnect:

- `Last-Event-ID` with a buffer of recent events on the server.
- The environment `revision` and a refetch of `GET /api/v1/sdk/config` with `If-None-Match`.

## Decision outcome

**Server-sent events over `fetch`.** `GET /api/v1/sdk/stream` is authenticated like every SDK endpoint, by the `Authorization` header. A query key would leak into logs; a token exchange adds a request and server state for every connection. Updates flow only from the server, so WebSockets add a protocol and proxy support for no gain.

**The stream only pushes, the SDK refetches.** The stream sends a `config` event, the same payload as `GET /api/v1/sdk/config`, after every change, and no event on connect. An SDK opens the stream and, once its headers arrive, fetches the configuration with `If-None-Match`; it does the same after every reconnect and ignores a configuration whose `revision` is not newer than its own. The server answers the stream's headers only after its subscription for the environment is active, so nothing published after that point is missed, and it keeps no event buffer. If the subscription cannot be made or the instance is at its stream limit, the stream is answered `503` with `Retry-After`; an SDK whose stream is refused still fetches the configuration and retries the stream later. A refetch after reconnect costs one indexed read when nothing changed (ADR 0007).

**Announcements after commit.** A transaction that raises an environment revision announces the new revision on Redis pub/sub after it commits, so no instance reads a configuration that is not yet visible. The request does not wait for the announcement. Each instance holds one subscription per environment with open streams, reads the configuration once per announcement and sends it to all of them; announcements that arrive during a read lead to one more read after it.

**Recovery from lost announcements and revocations.** Pub/sub drops messages while a connection is down. After the subscriber connection reconnects, and every 30 seconds for each environment with open streams, an instance compares the environment revision with the last one it sent (before the first send, the one it read once the subscription was active) and sends the newer configuration. Revoking or rotating a key is announced the same way, after the revocation commits; a stream checks that its key is still active once it listens for revocations, and the keys of open streams are rechecked on the same schedule, so a lost message delays a change or a close by at most 30 seconds.

**Limits.** Each instance accepts a configured number of open streams and answers `503` with `Retry-After` above it; client keys are public, so this bounds what an instance holds open, but not the share of one caller: one caller can take every stream. A client that cannot keep up is dropped once Nest has 4 MiB of events queued for it, Nest's default; it reconnects and refetches. A heartbeat comment every 15 seconds keeps idle connections open through proxies.

**CORS on SDK endpoints.** `/api/v1/sdk/*` answers any origin with `Access-Control-Allow-Origin: *` and no credentials: client keys are public, and SDK endpoints read no cookies. Preflight requests are answered before key checks, and errors carry the same headers, so a browser SDK can read a `401` or `403`. Admin endpoints get no CORS headers.

**No buffering on the way.** The stream is sent with `Cache-Control: no-transform` and `X-Accel-Buffering: no` and is never compressed, so proxies pass each event on as it is written.

**HTTP/2 at the edge.** Over HTTP/1.1 a browser opens at most six connections per origin, and every open tab holds one stream. Deployments that serve browser SDKs put HTTP/2 in front of the server.

### Consequences

- Good: no key in any URL, and one way to authenticate every SDK endpoint.
- Good: no shared event log; an SDK that missed events, reconnected or started fresh recovers the same way.
- Good: a failed Redis delays updates but never fails or slows a publish, and the kill switch still reaches open streams within 30 seconds.
- Bad: an SDK cannot use the browser's built-in `EventSource`; it parses the stream itself.
- Bad: every reconnect costs a configuration request, even a cheap one.
- Bad: there is no per-key or per-address limit, so one caller can use up an instance's streams.
- Bad: each instance polls the revision of every environment with open streams every 30 seconds.

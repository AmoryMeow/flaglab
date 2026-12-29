# @flaglab/sdk-js

The JavaScript SDK for Flaglab: it keeps the flag configuration of one environment, evaluates flags locally with `@flaglab/rules`, and receives updates over a server-sent event stream. It runs in browsers and on servers.

It is being built in #18 and has no public API yet. So far it holds the parser for the `text/event-stream` responses of `GET /api/v1/sdk/stream` (ADR 0008).

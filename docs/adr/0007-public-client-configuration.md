---
status: accepted
date: 2026-12-29
---

# 0007 The configuration served to client keys is public

Issue: #16

## Context and problem statement

SDKs fetch the configuration of their environment from `GET /api/v1/sdk/config` and evaluate flags locally (ADR 0001, ADR 0003). Client keys are embedded in browser and mobile applications (ADR 0006), so anything a client key receives can be read by anyone who can open the application. What does an SDK receive, and what follows for the data people put into flags?

## Decision drivers

- Reading a flag needs no network call, works offline and adds no load on the server per evaluation.
- One configuration per environment, so it can be served and cached as a whole and identified by the environment revision.
- People editing flags must know what becomes public.

## Considered options

- Local evaluation with the whole configuration of the environment, for client and server keys alike.
- Local evaluation with a configuration filtered per key type, where some flags are hidden from client keys.
- Remote evaluation for client keys: the SDK sends its context, and the server answers only the results.

## Decision outcome

**Local evaluation with the whole configuration.** Client and server keys receive the same payload: the environment configuration of ADR 0001, the latest published version of every flag that is not archived, plus `revision`, the environment revision from #15. `revision` does not change evaluation, so it does not raise `formatVersion`; `parseEnvelope()` returns it when it is present.

**The configuration is public.** Every flag of the environment is readable with a client key: flag keys, variant values, salts and every rule with the attributes and values it checks. Personal data and secrets must not be put into any flag: no e-mail addresses or other identifying values in lists, no internal hostnames or tokens in variant values. A flag key and its variant values should read as harmless if a competitor sees them.

**Revalidation is cheap.** The response carries an `ETag` built from the format version, a hash of the environment and the revision, with `Cache-Control: private, no-cache` and `Vary: Authorization`. A request whose `If-None-Match` names the current configuration is answered `304` after reading only the revision. The server compares `If-None-Match` itself, because `fetch` marks a request with its own `If-None-Match` as `Cache-Control: no-cache`, and Express's `req.fresh` then always reports it as stale.

**Planned alternative.** Remote evaluation for client keys is planned for a later version: the server evaluates a context and returns only the results, so rules stay private. It will be a separate endpoint and key setting, so the current public payload keeps working.

### Consequences

- Good: flag reads cost no network call, survive a lost connection, and the server load does not grow with the number of evaluations.
- Good: one payload and one `ETag` per environment; an unchanged configuration costs one indexed read.
- Bad: rules cannot hold personal data or secrets; targeting by a list of users needs IDs that reveal nothing.
- Bad: hiding some flags from client keys later would narrow what they receive, a breaking change; until remote evaluation exists, a flag that must stay private belongs in a separate project that has no client keys, since every flag of a project is in all of its environments.

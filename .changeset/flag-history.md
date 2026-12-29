---
'@flaglab/contracts': patch
'@flaglab/server': patch
---

Add the version history of a flag in one environment, `GET /projects/{key}/flags/{flag}/environments/{environment}/versions`: newest first with cursor pagination, each version with its `change`, `restoredVersion` for a rollback and the configuration SDKs received, without the salt. Add `POST …/versions/{version}/rollback` with `{ baseVersion }`, which publishes the rules and the default outcome of an earlier version and keeps the on/off state, the variants, the off variant and the salt; an unknown version answers `404 VERSION_NOT_FOUND`, and a version that uses a variant the flag no longer has `409 VARIANT_REMOVED`. Add `POST /projects/{key}/flags/{flag}/reshuffle-salt`, which gives the flag a new salt and publishes it in every environment. `@flaglab/contracts` exports `flagVersionListSchema`, `listVersionsQuerySchema` and `rollbackSchema`.

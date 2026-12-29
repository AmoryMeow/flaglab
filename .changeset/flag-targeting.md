---
'@flaglab/contracts': patch
'@flaglab/server': patch
---

Add `PUT /projects/{key}/flags/{flag}/environments/{environment}/targeting`, which saves the rules and the default outcome of a flag in one environment and publishes them as a new version. The request sends `baseVersion`, the version it is based on; any other version answers `409 VERSION_CONFLICT` with the member `currentVersion`. The server assigns ids to new rules, and kept rules keep theirs in any order. Limits: 200 rules, 20 checks per rule, 1000 values in one check and 256 characters in one value. A variant used by a rule cannot be removed, and the flag response shows the `rules` of each environment. The whole request body is at most 100 KB (`413 PAYLOAD_TOO_LARGE`). `@flaglab/contracts` exports `updateTargetingSchema`, `checkRequestSchema`, `ruleSchema` and the limits.

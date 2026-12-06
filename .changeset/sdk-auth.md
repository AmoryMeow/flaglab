---
'@flaglab/server': patch
---

Authenticate every request under `/api/v1/sdk/` with an API key in `Authorization: Bearer`. A missing, malformed, unknown or revoked key answers `401`, and a server key sent from a browser answers `403`. Paths are matched case-sensitively, so `/API/v1/...` is not found.

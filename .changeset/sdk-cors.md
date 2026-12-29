---
'@flaglab/server': patch
---

SDK endpoints under `/api/v1/sdk/` answer browsers on any origin: `Access-Control-Allow-Origin: *` without credentials, preflight requests answered `204` before the key check, and `ETag`, `Retry-After` and `X-Request-Id` readable by the browser, also on a `401` or `403`. Admin endpoints send no CORS headers. ADR 0008 records how configuration changes will reach connected SDKs.

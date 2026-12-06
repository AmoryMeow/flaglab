---
'@flaglab/server': patch
---

The OpenAPI document gives every operation a default response, Problem Details as `application/problem+json`, so clients generated from it handle errors that an operation does not list, such as `500`.

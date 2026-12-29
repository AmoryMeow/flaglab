---
'@flaglab/server': patch
---

Revoking or rotating an API key closes the key's open SDK streams on every server instance within a second, and reconnecting with it answers `401 INVALID_API_KEY`. The revocation is announced after it commits; a stream checks its key once it listens for revocations, and each instance rechecks the keys of its open streams every 30 seconds and after its Redis subscriber reconnects.

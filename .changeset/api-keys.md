---
'@flaglab/contracts': patch
'@flaglab/server': patch
---

Add API keys: create client and server keys for an environment, list and read them, rotate a key into a new one and revoke a key. A key is shown in plaintext only when it is created; the server stores its SHA-256 hash.

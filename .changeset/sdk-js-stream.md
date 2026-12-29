---
'@flaglab/sdk-js': patch
---

The client keeps its configuration up to date over the server-sent event stream: it reconnects with backoff, fetches the configuration after every connect and every failed attempt, and stops when the server refuses the key.

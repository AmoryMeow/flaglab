---
'@flaglab/server': patch
---

Every change that raises an environment revision, archiving included, is announced on Redis pub/sub once its transaction commits, so other server instances hear about it. The request does not wait for the announcement, and a failed announcement is logged. Each instance opens a second Redis connection for subscriptions, which closes with the application, also while Redis is down.

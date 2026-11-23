---
'@flaglab/rules': patch
'@flaglab/contracts': patch
---

A flag whose `key` differs from its key in the configuration's `flags` is malformed: `evaluate()` returns `MALFORMED_FLAG`, and the configuration schema rejects it (ADR 0004).

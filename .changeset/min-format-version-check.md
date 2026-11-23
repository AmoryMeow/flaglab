---
'@flaglab/rules': patch
---

A flag whose `minFormatVersion` is not an integer from 1 is `MALFORMED_FLAG` whatever its value; before, a value such as 1.5 gave `UNSUPPORTED_FLAG_FORMAT` (ADR 0005).

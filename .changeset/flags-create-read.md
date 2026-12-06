---
'@flaglab/contracts': patch
'@flaglab/server': patch
---

Add flags: create a boolean or string flag in a project and read it with its state in every environment. A boolean flag gets the variants `true` and `false`; every environment starts disabled with the default outcome from the request. The server generates the flag's salt. `@flaglab/contracts` exports the request and response schemas `createFlagSchema` and `flagSchema`, `outcomeRequestSchema` for outcomes in requests, and `BOOLEAN_FLAG_VARIANTS`.

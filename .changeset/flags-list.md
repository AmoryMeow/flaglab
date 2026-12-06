---
'@flaglab/contracts': patch
'@flaglab/server': patch
---

Add the list of a project's flags: ordered by key, with search by key and name, filters by archived state and source, and cursor pagination. Each item shows whether the flag is on, and since when it is killed, in every environment. `@flaglab/contracts` exports `listFlagsQuerySchema` and `flagListSchema`.

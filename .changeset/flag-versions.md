---
'@flaglab/contracts': patch
'@flaglab/server': patch
---

Every flag now has published versions, numbered from 1 per environment, and every environment has a revision that grows with each publish. Creating a flag publishes version 1 in every environment, and the flag response shows the current `version` of each environment. The migration gives every existing flag version 1 in every environment from its current state.

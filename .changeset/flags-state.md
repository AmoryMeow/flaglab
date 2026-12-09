---
'@flaglab/contracts': patch
'@flaglab/server': patch
---

Add turning a flag on and off in one environment, killing it in chosen environments or in all of them, and archiving and unarchiving it. A kill turns the flag off where it is on and keeps the time until the flag is turned on again. An archived flag cannot be changed, and comes back from the archive off everywhere. `@flaglab/contracts` exports `killFlagSchema`.

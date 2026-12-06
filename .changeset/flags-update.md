---
'@flaglab/contracts': patch
'@flaglab/server': patch
---

Add changing a flag: its name, description, owner, the variants of a string flag and the off variant. Fields left out keep their value. A variant that is the off variant or is used by an environment's default outcome cannot be removed. `@flaglab/contracts` exports `updateFlagSchema` and `referencedVariants`.

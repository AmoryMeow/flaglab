---
'@flaglab/server': patch
---

Changes to a flag publish new versions where the configuration SDKs receive changed: turning a flag on or off and killing it publish in the environments whose state changed, changing variants or the off variant and unarchiving publish in every environment, and archiving raises every revision without a new version. Changing only the name, description or owner, or a request that changes nothing, publishes nothing.

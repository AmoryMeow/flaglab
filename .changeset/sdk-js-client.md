---
'@flaglab/sdk-js': patch
---

Add `createClient()`: it loads the configuration of the key's environment once and reads flags synchronously with `getValue()` and `getDetails()`.

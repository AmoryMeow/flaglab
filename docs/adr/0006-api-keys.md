---
status: accepted
date: 2026-12-05
---

# 0006 API keys

Issue: #12

## Context and problem statement

SDKs authenticate with an API key scoped to one environment of one project. Client keys are embedded in browser and mobile apps and are public by design; server keys belong to backend services and must stay secret. Keys are hashed at rest and shown once. How should keys look, how does the server find the key a request carries, how is a key replaced, and what may a key do?

## Decision drivers

- A leaked database must not leak working keys.
- A key found in a repository, a log or a browser bundle is recognisable as a Flaglab key, and its type is visible.
- Authenticating a request costs one indexed lookup.
- A key that already exists never gains rights when Flaglab adds features.

## Considered options

- Lookup: store a slow password hash (bcrypt, scrypt) with a public key ID in the key, or store a SHA-256 hash of the whole key and look it up by that hash.
- Replacement: rotation that revokes the old key at once, or rotation with a grace period during which both keys work.
- Rights: client and server keys that may later write, or read-only keys with a separate type for writes.

## Decision outcome

**Format.** A key is `flaglab_client_` or `flaglab_server_` followed by 32 bytes from a cryptographically secure generator, encoded as base64url without padding (43 characters). The prefix names the product and the type, so secret scanners and people can recognise a leaked key and tell a server key from a client key. Only the last 4 characters are stored in plaintext, as a hint for people to tell keys apart.

**Lookup by SHA-256.** The server stores the SHA-256 hash of the whole key and finds a key with an indexed lookup by that hash. A slow hash protects low-entropy secrets such as passwords from guessing; a key with 256 random bits cannot be guessed, so a fast hash is enough and needs no pepper. The plaintext is never compared, so no constant-time comparison is needed: the lookup time depends only on the hash, which an attacker cannot steer towards the hash of a valid key.

**Rotation revokes at once.** Rotating a key creates a key with the same type and name and revokes the old one in the same transaction. Rotation is the answer to a leak, and a grace period would keep a leaked key working. A planned replacement without downtime creates a second key, deploys it, and revokes the old key later; each environment allows 10 keys that are not revoked, which leaves room for that.

**Read-only keys.** Client and server keys only read configuration. Writing, for example pushing flag definitions from CI, will get a key type of its own, so no key issued before can do more than it could when it was issued. The `type` field of a key is open: clients must handle a type they do not know.

**Server keys in browsers.** A request with a server key that carries an `Origin` or `Sec-Fetch-Site` header is rejected with `403 SERVER_KEY_IN_BROWSER`, whose detail says the key must be rotated. Browsers send these headers and server HTTP clients usually do not, so the check catches the common mistake of shipping a server key in a frontend bundle. It is not a security boundary: any non-browser client can omit the headers, and the key is already exposed once a browser sends it.

### Consequences

- Good: a database dump contains no usable keys; authentication is one indexed lookup without a costly hash.
- Good: leaked keys are recognisable by their prefix, and a server key used from a browser is reported early.
- Bad: rotation breaks every running client of the old key until it gets the new one; planned replacements need the two-key procedure.
- Bad: the hint of 4 characters and the prefix are stored in plaintext, so they cannot be treated as secret.

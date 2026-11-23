---
status: accepted
date: 2026-11-23
---

# 0002 Bucketing algorithm

Issue: #6

## Context and problem statement

A rollout splits subjects between variants by weight. Every SDK and the server must put the same subject into the same variant, or a user sees one variant in the browser and another on the server, and an experiment's numbers mean nothing. Assignments must also stay stable for months, across SDK releases and languages. The bucketing algorithm is therefore a public contract, specified precisely enough that an SDK in another language can implement it from this record alone.

## Decision drivers

- The same result in TypeScript, Python, Java, Go, Swift and any other SDK language.
- No dependencies in `rules`, which runs on servers, in browsers and in React Native without `TextEncoder` or crypto APIs.
- An even spread: similar identifiers such as `user-1` and `user-2` must not land in neighbouring buckets.
- A way to introduce a better algorithm later without silently moving existing users.

## Considered options

- **Hash function**
  - MurmurHash3, x86 32-bit variant.
  - A cryptographic hash (SHA-1 or SHA-256), truncated.
  - FNV-1a.
  - xxHash32.
- **Mapping a hash to a bucket**
  - `hash mod 10000`.
  - Multiply and shift: `(hash × 10000) >> 32`.

## Decision outcome

**MurmurHash3 x86 32-bit with `mod 10000`.** MurmurHash3 spreads similar inputs well, is about forty lines without dependencies, and has mature implementations in every language an SDK is likely to use. A cryptographic hash would have to be written by hand in `rules` for no benefit: bucketing needs an even spread, not resistance to attacks. FNV-1a spreads similar inputs noticeably worse. xxHash32 is as good, but its libraries are less common across languages. Multiply and shift has the same tiny bias as `mod` and is easier to get wrong in languages without unsigned 64-bit arithmetic.

### The algorithm (version 1)

```
input   = salt + ":" + subjectId
bytes   = UTF-8 encoding of input, after replacing every lone surrogate with U+FFFD
hash    = MurmurHash3_x86_32(bytes, seed = 0), read as an unsigned 32-bit integer
bucket  = hash mod 10000                     (an integer from 0 to 9999)
```

- **`subjectId`** is the value of the rollout's bucketing key in the context (`userId`, `accountId` or `deviceId`, see ADR 0001). **`salt`** is the rollout's own salt if it has one, otherwise the flag's salt.
- **Input.** `subjectId` is always a string, even where an SDK's own type for an identifier is a number: a numeric `userId` is not hashed as a number. Whether a number, an empty string or a missing value counts as a missing bucketing key is decided by the evaluation engine (#7), before bucketing. The input is the string's sequence of Unicode scalar values. A lone surrogate, which a JavaScript string can contain, becomes U+FFFD (bytes `EF BF BD`), exactly as `TextEncoder` does. No Unicode normalisation, trimming or case folding is applied: `User1` and `user1`, and the NFC and NFD forms of `é`, are different subjects.
- **Hash.** MurmurHash3, x86 32-bit variant, seed 0, reading 4-byte blocks as little-endian integers, with the standard tail and finalisation steps.
- **Unsigned result.** The 32-bit hash is read as an unsigned integer from 0 to 2^32 − 1. Reading it as signed changes the bucket for every hash at or above 2^31.
- **Separator.** The salt and the subject are joined with `:`. Because a salt may itself contain `:`, the salt `a:b` with the subject `c` hashes the same as the salt `a` with the subject `b:c`. Within one rollout the salt is fixed, so no two subjects collide; across rollouts with different salts, a coincidence of the joined strings only correlates two unrelated splits, which does not affect correctness.
- **Bias.** `2^32 mod 10000 = 7296`, so buckets 0–7295 receive one more of the 2^32 hash values than buckets 7296–9999: about 0.0002% more subjects each. This is far below any effect a rollout or an experiment can measure, and the simpler formula is worth more than removing it.

### From a bucket to a variant

A rollout is an ordered list of splits with weights in basis points that sum to 10000 (ADR 0001). Split _i_ covers the buckets `[sum of the weights before it, sum including it)`. A split with weight 0 covers no buckets. Reordering the splits moves subjects between variants, so the order is part of the contract.

### Example

| Step                          | Value                                                |
| ----------------------------- | ---------------------------------------------------- |
| salt, subjectId               | `a1b2c3`, `u_123`                                    |
| input                         | `a1b2c3:u_123`                                       |
| hash (unsigned)               | 2872858283                                           |
| bucket                        | 8283                                                 |
| rollout `on` 1000, `off` 9000 | `on` covers 0–999, `off` covers 1000–9999: **`off`** |

Reading the same hash as signed (−1422109013) gives a different bucket: 987 in Python, whose `%` returns a non-negative result, and −9013, not a bucket at all, in JavaScript or Java.

The known-answer vectors in `packages/rules/fixtures` list more inputs, each with the 32-bit hash and the bucket, so an implementation in another language can see at which step it diverges.

### Versioning

This algorithm is version 1, an integer exported by `rules`. A configuration without an algorithm field means version 1, so configurations in format 1 need no change. A future algorithm is introduced as a new configuration field, and a flag that selects any algorithm other than 1 always gets a higher `minFormatVersion` (ADR 0001). Without that, an older SDK would drop the unknown field as it drops every unknown field, bucket the flag with algorithm 1 and serve users a different variant than newer SDKs. Existing flags keep algorithm 1 until they are migrated deliberately.

### Pitfalls in other languages

- **Python.** `mmh3.hash()` returns a signed integer; pass `signed=False`. `str.encode('utf-8')` raises on a lone surrogate: replace surrogates with U+FFFD first.
- **Java.** Guava's `Hashing.murmur3_32()` hashes supplementary characters such as emoji incorrectly in `hashString`; use `murmur3_32_fixed()`, or hash the UTF-8 bytes. `String.getBytes(UTF_8)` writes `?` for a lone surrogate instead of U+FFFD. Java has no unsigned `int`: use `Integer.toUnsignedLong(hash) % 10000`.
- **Go.** Converting a string with invalid UTF-8 to bytes keeps the invalid bytes; replace them with U+FFFD before hashing.
- **Any language.** Hash the UTF-8 bytes, never UTF-16 code units or a platform's default encoding.

## Consequences

- Good: one short algorithm that every SDK can implement and check against shared vectors.
- Good: a new algorithm can ship without moving existing users, because flags that use it are skipped by SDKs that do not know it.
- Bad: SDK authors must handle lone surrogates and the unsigned result explicitly in some languages; the vectors exist to catch both.
- Neutral: buckets are spread evenly but not perfectly; the bias is documented above.

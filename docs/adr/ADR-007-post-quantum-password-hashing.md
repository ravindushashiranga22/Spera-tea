# ADR-007: Post-quantum-robust password storage

- Status: Accepted (Phase 2)
- Date: 2026-12-10
- Request: "adding password encryption method to postquantom encryptions"

## Context

The product owner asked for password protection based on post-quantum cryptography. Two facts
shape the answer:

1. **Passwords must be hashed, not encrypted.** Encryption is reversible: anyone holding the key
   (an attacker who steals it, an insider, a backup) recovers every password in plain text. OWASP and
   NIST SP 800-63B both require a slow, salted, one-way password hash. Encrypting passwords, even
   with a post-quantum cipher, would make the system *less* secure.
2. **The NIST post-quantum standards do not cover password storage.** FIPS 203 (ML-KEM) is key
   exchange; FIPS 204 (ML-DSA) and FIPS 205 (SLH-DSA) are signatures. None of them stores or
   verifies passwords.

What a quantum computer changes for password hashes: Grover's algorithm gives at most a square-root
speed-up on brute-force search. Shor's algorithm, which breaks RSA and elliptic curves, does not
apply to hash functions. The protection against quantum attackers is therefore large output and key
sizes plus a memory-hard function. Memory-hard functions are also costly to run on quantum hardware.

## Decision

Password storage (`apps/api/src/services/passwords.ts`):

| Measure | Value | Why |
|---|---|---|
| Algorithm | **Argon2id** (RFC 9106), via the `argon2` package | Memory-hard; OWASP's first choice |
| Cost (production) | 64 MiB memory, 3 passes, 1 lane | Above the OWASP minimum (19 MiB, t=2); about 0.1–0.3 s per login |
| Output | **256-bit** hash | Even under Grover, a preimage search costs about 2^128 |
| Salt | 128-bit random, per password | Defeats precomputed tables |
| Pepper | **256-bit secret key** (`PASSWORD_PEPPER`), passed as Argon2's `secret` input | A stolen database alone cannot be attacked offline; 256-bit keys keep a 128-bit margin against Grover |
| Pepper rotation | `PASSWORD_PEPPER_PREVIOUS`; a successful login re-hashes with the new pepper | Rotate without forcing password resets |
| Timing | Unknown emails are checked against a dummy hash | Response time does not reveal which emails exist |

Related measures that are part of the same post-quantum posture:

- **Session tokens** are 256-bit random values; only their SHA-256 is stored (ADR-003).
- **Transport (planned, Phase 8)**: offer the hybrid key exchange `X25519MLKEM768`
  (X25519 combined with ML-KEM-768, FIPS 203) on the TLS endpoint. This protects passwords and
  session cookies in transit against "harvest now, decrypt later" recording. Hybrid means the
  connection stays at least as strong as classic X25519 even if ML-KEM were broken.
  Verified so far: Node v24.14.0 ships OpenSSL 3.5.5, and `tls.createSecureContext({ ecdhCurve:
  "X25519MLKEM768:X25519" })` is accepted, while an invalid name is rejected. Verified in Phase 8 at the
  Caddy reverse proxy: a handshake offering only `X25519MLKEM768` succeeds (ADR-008).

## Consequences

- `PASSWORD_PEPPER` is a required secret. It must live outside MongoDB and outside database backups,
  for example in the host's secret store. **If it is lost, no existing password can be verified**,
  and every account needs a reset.
- Login costs about 64 MiB of memory for a short time; the per-IP and per-account login rate limits
  bound this.
- Tests use reduced cost parameters (`TEST_HASH_PARAMS`) for speed. The production parameters are
  fixed in code and covered by a unit test.
- Not done, on purpose: encrypting passwords, or a custom "PQ hash" construction. Argon2id with a
  keyed pepper is the reviewed, standard answer; inventing cryptography is riskier than anything it
  would gain.

## Alternatives considered

- **Encrypting passwords with ML-KEM or AES-256.** Rejected: reversible (see Context).
- **bcrypt.** Rejected: not memory-hard, and it truncates input at 72 bytes.
- **HMAC-then-hash pepper.** Equivalent strength; Argon2's built-in `secret` input is simpler and
  standard.
- **Pepper held in an HSM or KMS.** Stronger, but needs infrastructure the project does not have yet.
  Can be added later behind the same interface.

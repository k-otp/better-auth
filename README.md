# @k-otp/better-auth

[English](./README.md) | [한국어](./README_ko.md)

Better Auth plugin for [K-OTP](https://k-otp.dev): issue and verify phone OTP
codes delivered by KakaoTalk AlimTalk, with SMS fallback on by default. The
code is never returned to your app and never logged. At sign-up it can also
check a number by [a text the person sends](#text-sign-up-only) (opt-in).

Peer dependency: `better-auth` `>=1.7.0 <2`. Runs on Cloudflare Workers, Bun,
and Node.js 20.19+ (Web Crypto and `fetch` only).

## Install

```bash
npm install @k-otp/better-auth better-auth
```

`@k-otp/sdk` is a regular dependency. The server plugin uses
`@k-otp/sdk/server` (`sk_` keys, fetch-only, no Node.js built-ins).

## Server

```ts
import { betterAuth } from "better-auth";
import { kotp } from "@k-otp/better-auth";

export const auth = betterAuth({
  plugins: [
    kotp({
      secretKey: process.env.KOTP_SECRET_KEY!, // sk_... never a pk_ key
      hashSecret: process.env.KOTP_HASH_SECRET!, // HMAC key, 16+ chars
    }),
  ],
});
```

Default mode is `verify`: a signed-in user adds a verified phone to their
account. Both routes require that session.

| Method | Path | Body | Client |
| --- | --- | --- | --- |
| POST | `/k-otp/issue` | `{ phoneNumber }` | `authClient.kOtp.issue({ phoneNumber })` |
| POST | `/k-otp/verify` | `{ code }` | `authClient.kOtp.verify({ code })` |

Paths sit under the Better Auth base path (`/api/auth` by default), so the
HTTP routes are `/api/auth/k-otp/issue` and `/api/auth/k-otp/verify`. They are
namespaced so they do not collide with Better Auth's built-in phone-number
plugin.

`issue` generates an `Idempotency-Key` (UUID), stores the pending issue
(issue id, phone hash, user id, expiry) and never returns the code. A network
error or HTTP 5xx is `KOTP_UNAVAILABLE` with `retryable: true`; the next
`issue` for the same user and number reuses that idempotency key. HTTP 402 is
`KOTP_CREDITS_EXHAUSTED` (status 402) so you can alert on credits separately
from other failures.

`verify` loads the pending issue owned by the session, calls K-OTP, and maps
`reasonCode` to a Better Auth `APIError`:

| `reasonCode` | `error.code` | HTTP |
| --- | --- | --- |
| `MISMATCH` | `KOTP_CODE_MISMATCH` | 400 |
| `MAX_ATTEMPTS` | `KOTP_MAX_ATTEMPTS` | 403 |
| `EXPIRED` | `KOTP_EXPIRED` | 400 |
| `ALREADY_VERIFIED` | success, if this session owns the issue | — |
| `REPLACED` | `KOTP_REPLACED` | 409 |
| `NOT_FOUND` | `KOTP_NOT_FOUND` | 404 |

Another session cannot verify the code: the lookup is scoped to the session
user, and K-OTP is not called (`KOTP_PENDING_ISSUE_NOT_FOUND`).

## Client

```ts
import { createAuthClient } from "better-auth/client";
import { kotpClient } from "@k-otp/better-auth/client";

export const authClient = createAuthClient({
  plugins: [kotpClient()],
});

await authClient.kOtp.issue({ phoneNumber: "010-1234-5678" });
await authClient.kOtp.verify({ code: "123456" });
```

Import the client plugin from `@k-otp/better-auth/client` in the browser. The
root entry loads the server plugin.

## Options

| Option | Default | |
| --- | --- | --- |
| `secretKey` | required | `sk_` / `sk_test_` key. |
| `hashSecret` | required | HMAC key for `phoneNumberHash`. Rotating it invalidates stored hashes. |
| `baseUrl` | `https://api.k-otp.dev/v1` | Must include `/v1`. |
| `purpose` | `phone_verify` or `phone_sign_in` | Same number + purpose replaces the previous code. |
| `template` | omitted | K-OTP `templateId`. |
| `smsFallback` | omitted (K-OTP default: on) | `false` is AlimTalk only. |
| `ttlSeconds` | K-OTP default 180 | 30–600. |
| `maxAttempts` | K-OTP default 5 | 1–10. |
| `mode` | `"verify"` | `"signIn"` opts into passwordless sign-in. |
| `text` | `false` | `true` adds [K-OTP Text](#text-sign-up-only). Refused with `mode: "signIn"`. |
| `uniquePhone` | `false` | Unique constraint on `phoneNumberHash`. Use `true` for sign-in. |
| `encrypt` | omitted | Called only on success, with the E.164 number. Ciphertext is stored. |
| `normalizePhone` | Korean `+82` helper | Must return E.164. |
| `cooldownSeconds` | `60` | Per number, after a successful issue. `0` disables. |
| `rateLimit` | issue 5/60s, verify 10/60s | Better Auth path rules (`window` in seconds). `false` omits a rule. The Text paths use the same rules, counted separately. |
| `onVerified` | omitted | `{ user, phoneHash, phone, mode }`. Do not log `phone`. |
| `fetch` | `globalThis.fetch` | Tests and proxies. |
| `signIn.getTempEmail` | `${hash}@users.phone.k-otp.invalid` | Not a mailbox. |
| `signIn.getTempName` | `K-OTP user` | No phone number in the name. |

## Text (sign-up only)

With K-OTP Text no code is sent. The person sends a short text from their own
phone, and K-OTP checks the sending number. It is off by default:

```ts
// server
kotp({
  secretKey: process.env.KOTP_SECRET_KEY!, // live sk_ key
  hashSecret: process.env.KOTP_HASH_SECRET!,
  text: true,
})

// client: adds the types of kOtp.text
kotpClient({ text: true })
```

| Method | Path | Body | Client |
| --- | --- | --- | --- |
| POST | `/k-otp/text/issue` | `{ phoneNumber }` | `authClient.kOtp.text.issue({ phoneNumber })` |
| POST | `/k-otp/text/verify` | `{}` | `authClient.kOtp.text.verify()` |

```ts
const { data } = await authClient.kOtp.text.issue({ phoneNumber });
if (data?.message) {
  // The person sends exactly `body` to `destination` before `expiresAt`.
  showInstructions(data.message.destination, data.message.body, data.expiresAt);
}

// When the person says the text is sent:
const result = await authClient.kOtp.text.verify();
if (result.data?.verified) {
  // The user now has a verified phone, as after a code.
} else if (result.data?.senderMismatch) {
  // "The text came from another number. Send it from the phone whose number you entered."
} else if (result.data) {
  // Not received yet. Not an error: let the person press the button again.
}
```

What you need:

- A live `sk_` key with the `otp:text:issue` and `otp:text:verify` scopes
  (keys do not have them by default) and an app with an approved service name.
  Text has no test mode: with an `sk_test_` key both routes answer
  `KOTP_TEXT_LIVE_KEY_REQUIRED`, and codes keep working.
- Prepaid Text balance, separate from credits. The first successful check uses
  one unit.
- Korean mobile numbers (010 and eight digits).

Rules for using it:

- K-OTP allows Text for sign-up only: a signed-in user who is completing
  sign-up. Do not use it to sign someone in, reset a password or approve a
  payment. `kotp()` throws when `text` is combined with `mode: "signIn"`.
- Show your service name and the purpose next to the message, and tell people
  never to send a code they received somewhere else.
- It shows which number sent the text. It is not real-name verification.
- Check when the person asks. Never poll.

The text must arrive within 180 seconds, and `verify` must be called within 600
seconds after it arrives. Until `expiresAt`, calling `issue` again for the same
number (a page reload) returns the same message without a cooldown. `message`
is `null` once the text has arrived: go straight to `verify`. A finished check
can be repeated and returns `verified: true` again; `onVerified` runs once.

`senderMismatch: true` means that the exact code arrived in time, but from another
number than the one entered. The same message can still pass from the right phone
until `expiresAt`, and no unit is used. After that, `KOTP_TEXT_EXPIRED` carries the
same field: ask for a new message and the right phone. The answer never tells
which number it came from. K-OTP sends the field from API 2.8.0 on.

`verify` checks the number the user entered last. `uniquePhone`, `encrypt`,
`onVerified` and the cooldown work as they do for codes. The cooldown is
counted per method, so a code that did not arrive does not block a text.

| `error.code` | HTTP | What to do |
| --- | --- | --- |
| `KOTP_TEXT_EXPIRED` | 400 | The time is over. Call `issue` again. |
| `KOTP_NOT_FOUND` | 404 | K-OTP no longer has the request. Call `issue` again. |
| `KOTP_PENDING_ISSUE_NOT_FOUND` | 404 | This user has no open Text. Call `issue`. |
| `KOTP_TEXT_BALANCE_EXHAUSTED` | 402 | Top up the Text balance, then repeat the same call. |
| `KOTP_UNAVAILABLE` | 503 | `retryable: true`. Repeat the same call later. |
| `KOTP_RATE_LIMITED` | 429 | Wait `retryAfter` seconds. |
| `KOTP_FORBIDDEN` | 403 | Check the key's scopes and the approved service name. |
| `KOTP_TEXT_LIVE_KEY_REQUIRED` | 403 | Use a live key. |
| `KOTP_TEXT_PHONE_UNSUPPORTED` | 400 | Not a Korean mobile number. |

K-OTP Once has no user or phone number to attach, so it is not part of this
plugin; use `@k-otp/sdk/server` for it.

## Sign-in mode

```ts
kotp({
  secretKey: process.env.KOTP_SECRET_KEY!,
  hashSecret: process.env.KOTP_HASH_SECRET!,
  mode: "signIn",
  uniquePhone: true,
})
```

Off by default. Trade-offs:

- A phone number is not a stable identity. Carriers recycle numbers. Anyone
  who later receives that number can sign into the account unless you add
  your own step-up (email, passkey) or expire phone trust.
- There is no email to recover the account. The stored email is a synthetic
  address derived from the hash (`…@users.phone.k-otp.invalid`). It is not
  deliverable. `emailVerified` stays false.
- Set `uniquePhone: true`. Without it, two rows with the same hash make
  sign-in fail with `KOTP_PHONE_AMBIGUOUS`.
- Ownership of the pending issue is an httpOnly signed cookie (`kotp_pending`),
  not a session. The cookie alone is not the code; verify still needs the
  code K-OTP sent.

`verify` mode does not create users. Use it when the account already exists.

## Schema

Generate a migration with the Better Auth CLI after adding the plugin:

```bash
npx auth@1.7.30 generate
```

Use the CLI version that matches your Better Auth installation. With the built-in Kysely adapter (including SQLite), apply the schema with `npx auth@1.7.30 migrate`. For Prisma or Drizzle, apply the generated schema with your ORM’s migration tool.

User fields (all `input: false`; clients cannot set them):

| Field | Stored | Returned on session |
| --- | --- | --- |
| `phoneNumberHash` | HMAC-SHA256 hex of `phone:` + E.164, keyed by `hashSecret` | yes |
| `phoneVerifiedAt` | date | yes |
| `phoneNumberEncrypted` | only when `encrypt` is set | no |

`uniquePhone: true` adds a unique constraint on `phoneNumberHash`. Unverified
users have a null hash, so they do not collide. Changing `uniquePhone` changes
the generated migration.

Pending issues live in `kotpIssue` (`issueId`, `phoneHash`, `userId`,
`ownerTokenHash`, `idempotencyKey`, `purpose`, `status`, `expiresAt`,
`createdAt`, and a short-lived `phoneSeal`). The seal is AES-GCM of the
normalized number under `hashSecret`, so `encrypt` / `onVerified` can run on
verify without a plaintext column. It is wiped when the row is consumed or
failed, and no endpoint returns it.

`text: true` needs no migration. Text uses the same table with its own `status`
values (`text_unknown`, `text_issued`, `text_failed`, `text_consumed`), so a
code never completes a Text and a text never completes a code. The message to
send is not stored.

Read a ciphertext the app stored:

```ts
import { readEncryptedPhone } from "@k-otp/better-auth";

const phone = await readEncryptedPhone(user, decrypt);
```

`hashPhoneNumber(e164, hashSecret)` reproduces `phoneNumberHash`.
`normalizeKoreanE164` is the default normalizer (`010-1234-5678`,
`+82 10 1234 5678` → `+821012345678`).

## Privacy

Store the hash by default. Persist the raw number only if you pass `encrypt`,
and only with a lawful basis (in Korea, consent or another basis under the
Personal Information Protection Act) that covers a phone number.

K-OTP, Kakao (AlimTalk), and the SMS carrier that delivers the fallback are
data processors for the send. Disclose them. K-OTP stores numbers as hashes
and never returns the code; this plugin follows the same rule. Do not log
request bodies. `hashSecret` must be high-entropy: a leaked secret plus the
hash column can be brute-forced over the Korean mobile range.

With Text, K-OTP receives the text the person sends, including its sending
number. Disclose that too.

Test keys (`sk_test_`) never send a message and never spend credits. See the
[test-mode guide](https://k-otp.dev/docs/guides/test-mode).

## Workers

See [docs/workers.md](./docs/workers.md). Wrangler resolves
`@k-otp/sdk/server` with the `workerd` condition, so the real client is used.

## Errors worth alerting on

`KOTP_CREDITS_EXHAUSTED` (HTTP 402) means the organization wallet cannot send.
`KOTP_TEXT_BALANCE_EXHAUSTED` (HTTP 402) means the separate Text balance is
empty.
`KOTP_UNAVAILABLE` (`retryable: true`) means the outcome may be unknown; retry
`issue`, do not mint your own idempotency key (the plugin keeps it).

## Publishing

Maintainers: [docs/releasing.md](./docs/releasing.md). The Release workflow
publishes through npm Trusted Publishing (OIDC) with provenance.

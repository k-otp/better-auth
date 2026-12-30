# @k-otp/better-auth

## 0.3.0 — 2026-12-30

### Minor changes

- [85e7430](https://github.com/k-otp/better-auth/commit/85e74303ab86b80c23071b130bb4080269b3b061) Text tells when the code came from another number than the one entered. `/k-otp/text/verify` answers `{ verified: false, senderMismatch: true }`, and `KOTP_TEXT_EXPIRED` has the same field once the time is over. The right phone can still send the same message until then. The field is left out in every other case. Needs K-OTP API 2.8.0; with an older API nothing changes. — Thanks @imjlk!

## 0.2.0 — 2026-12-25

### Minor changes

- [b4a7c83](https://github.com/k-otp/better-auth/commit/b4a7c83a77e2cc952e803238a54505adb49f6eed) Add K-OTP Text: with `text: true`, a signed-in user who is completing sign-up can verify a Korean mobile number by sending a text from it.
  
  It adds `POST /k-otp/text/issue` and `POST /k-otp/text/verify`, and `authClient.kOtp.text.issue` / `verify` with `kotpClient({ text: true })`. `verified: false` means the text has not arrived yet and is not an error. Text is for sign-up only, so `kotp()` refuses it with `mode: "signIn"`. It needs a live `sk_` key with the `otp:text:issue` and `otp:text:verify` scopes, an approved service name and prepaid Text balance, which is separate from credits. New error codes: `KOTP_TEXT_EXPIRED`, `KOTP_TEXT_BALANCE_EXHAUSTED`, `KOTP_TEXT_PHONE_UNSUPPORTED` and `KOTP_TEXT_LIVE_KEY_REQUIRED`.
  
  Off by default. No migration is needed, and codes work as before. Requires `@k-otp/sdk` 2.7.0. — Thanks @imjlk!

### Patch changes

- [c1cd836](https://github.com/k-otp/better-auth/commit/c1cd836a15fc1b5f154d48183e659a5a9aec7465) Update the phone verification plugin to K-OTP SDK 2.6.2 and verify compatibility with Better Auth 1.7.30. The Node.js minimum is 20.19.0, matching the SDK. The server plugin reports its installed package version. Node.js TypeScript projects now retain endpoint types with both ESM and CommonJS imports. — Thanks @imjlk!
- [8d22577](https://github.com/k-otp/better-auth/commit/8d22577b106ed893a910aa194ac0ba77d931c6d1) Fix plugin type inference so `authClient.kOtp.issue` / `verify` stay typed, including next to `organizationClient()` and `magicLinkClient()`.
  
  `kotp()` and `kotpClient()` no longer widen to `BetterAuthPlugin`, which had erased those methods and sibling plugins. The registry key is `k-otp` (matching the plugin id), and `@better-auth/core` is a peer dependency (`^1.7.13`, the range Better Auth 1.7.13 pins and its published plugins peer) so the augmentation resolves when the installer does not hoist it. Error codes use Better Auth 1.7 `defineErrorCodes`. Paths are unchanged: `POST /k-otp/issue`, `POST /k-otp/verify`. — Thanks @imjlk!

## 0.1.0 — 2026-10-26

### Minor changes

- [2d6319c](https://github.com/k-otp/better-auth/commit/2d6319c3d526990d9ace374a464f0da87f89fa1e) Initial release of the Better Auth plugin for K-OTP phone verification.
  `kotp()` issues and verifies codes through `@k-otp/sdk/server` without ever
  returning the code. Default mode attaches a verified phone to a signed-in
  user; `mode: "signIn"` is an opt-in passwordless sign-in. — Thanks imjlk!

### Patch changes

- Keep `authClient.kOtp.issue` and `authClient.kOtp.verify` typed, including next to organization and magic link. `kotp()` no longer widens to `BetterAuthPlugin`. The registry key is `k-otp`, and `@better-auth/core` is a peer dependency so that augmentation resolves under isolated installs. Paths are unchanged (`POST /k-otp/issue`, `POST /k-otp/verify`).


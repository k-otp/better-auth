---
npm/@k-otp/better-auth: minor
---

Add K-OTP Text: with `text: true`, a signed-in user who is completing sign-up can verify a Korean mobile number by sending a text from it.

It adds `POST /k-otp/text/issue` and `POST /k-otp/text/verify`, and `authClient.kOtp.text.issue` / `verify` with `kotpClient({ text: true })`. `verified: false` means the text has not arrived yet and is not an error. Text is for sign-up only, so `kotp()` refuses it with `mode: "signIn"`. It needs a live `sk_` key with the `otp:text:issue` and `otp:text:verify` scopes, an approved service name and prepaid Text balance, which is separate from credits. New error codes: `KOTP_TEXT_EXPIRED`, `KOTP_TEXT_BALANCE_EXHAUSTED`, `KOTP_TEXT_PHONE_UNSUPPORTED` and `KOTP_TEXT_LIVE_KEY_REQUIRED`.

Off by default. No migration is needed, and codes work as before. Requires `@k-otp/sdk` 2.7.0.

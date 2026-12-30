---
npm/@k-otp/better-auth: minor
---

Text tells when the code came from another number than the one entered. `/k-otp/text/verify` answers `{ verified: false, senderMismatch: true }`, and `KOTP_TEXT_EXPIRED` has the same field once the time is over. The right phone can still send the same message until then. The field is left out in every other case. Needs K-OTP API 2.8.0; with an older API nothing changes.

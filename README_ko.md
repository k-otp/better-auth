# @k-otp/better-auth

[English](./README.md) | [한국어](./README_ko.md)

[K-OTP](https://k-otp.dev)용 Better Auth 플러그인입니다. 인증번호는 카카오
알림톡으로 전달되고, 알림톡 실패 시 SMS 대체가 기본으로 켜져 있습니다. 코드는
앱에 반환되지 않고 로그에도 남지 않습니다. 회원가입 때는 [이용자가 직접 보내는
문자](#문자-발신-인증text-회원가입-전용)로 번호를 확인할 수도 있습니다(옵트인).

피어 의존성: `better-auth` `>=1.7.0 <2`. Cloudflare Workers, Bun, Node.js 20.19+
에서 동작합니다 (Web Crypto와 `fetch`만 사용).

## 설치

```bash
npm install @k-otp/better-auth better-auth
```

`@k-otp/sdk`는 일반 의존성입니다. 서버 플러그인은 `@k-otp/sdk/server`
(`sk_` 키, fetch만 사용, Node.js 내장 모듈 없음)를 씁니다.

## 서버

```ts
import { betterAuth } from "better-auth";
import { kotp } from "@k-otp/better-auth";

export const auth = betterAuth({
  plugins: [
    kotp({
      secretKey: process.env.KOTP_SECRET_KEY!, // sk_... pk_ 키는 안 됩니다
      hashSecret: process.env.KOTP_HASH_SECRET!, // HMAC 키, 16자 이상
    }),
  ],
});
```

기본 모드는 `verify`입니다. 로그인한 사용자가 계정에 인증된 전화번호를
추가합니다. 두 엔드포인트 모두 세션이 필요합니다.

| 메서드 | 경로 | 본문 | 클라이언트 |
| --- | --- | --- | --- |
| POST | `/k-otp/issue` | `{ phoneNumber }` | `authClient.kOtp.issue({ phoneNumber })` |
| POST | `/k-otp/verify` | `{ code }` | `authClient.kOtp.verify({ code })` |

Better Auth 베이스 경로(기본 `/api/auth`) 아래이므로 실제 HTTP 경로는
`/api/auth/k-otp/issue`, `/api/auth/k-otp/verify`입니다. Better Auth 내장
phone-number 플러그인과 경로가 겹치지 않도록 `kotp` 접두사를 씁니다.

`issue`는 `Idempotency-Key`(UUID)를 만들고, 대기 중인 발급(issue id, 번호
해시, 사용자 id, 만료)을 서버에 저장하며 코드는 반환하지 않습니다. 네트워크
오류나 HTTP 5xx는 `KOTP_UNAVAILABLE`(`retryable: true`)입니다. 같은 사용자·
번호로 다시 `issue`하면 그 멱등 키를 재사용합니다. HTTP 402는
`KOTP_CREDITS_EXHAUSTED`(상태 402)라서 크레딧 소진만 따로 알릴 수 있습니다.

`verify`는 세션이 소유한 대기 발급만 확인하고, K-OTP `reasonCode`를 Better
Auth `APIError`로 바꿉니다.

| `reasonCode` | `error.code` | HTTP |
| --- | --- | --- |
| `MISMATCH` | `KOTP_CODE_MISMATCH` | 400 |
| `MAX_ATTEMPTS` | `KOTP_MAX_ATTEMPTS` | 403 |
| `EXPIRED` | `KOTP_EXPIRED` | 400 |
| `ALREADY_VERIFIED` | 이 세션 소유이면 성공으로 처리 | — |
| `REPLACED` | `KOTP_REPLACED` | 409 |
| `NOT_FOUND` | `KOTP_NOT_FOUND` | 404 |

다른 세션은 코드를 검증할 수 없습니다. 조회가 세션 사용자로 한정되고 K-OTP는
호출되지 않습니다 (`KOTP_PENDING_ISSUE_NOT_FOUND`).

## 클라이언트

```ts
import { createAuthClient } from "better-auth/client";
import { kotpClient } from "@k-otp/better-auth/client";

export const authClient = createAuthClient({
  plugins: [kotpClient()],
});

await authClient.kOtp.issue({ phoneNumber: "010-1234-5678" });
await authClient.kOtp.verify({ code: "123456" });
```

브라우저에서는 `@k-otp/better-auth/client`만 가져오세요. 루트 엔트리는 서버
플러그인을 로드합니다.

## 옵션

| 옵션 | 기본값 | |
| --- | --- | --- |
| `secretKey` | 필수 | `sk_` / `sk_test_` 키. |
| `hashSecret` | 필수 | `phoneNumberHash`용 HMAC 키. 바꾸면 저장된 해시가 무효가 됩니다. |
| `baseUrl` | `https://api.k-otp.dev/v1` | `/v1`을 포함해야 합니다. |
| `purpose` | `phone_verify` 또는 `phone_sign_in` | 같은 번호 + purpose는 이전 코드를 대체합니다. |
| `template` | 생략 | K-OTP `templateId`. |
| `smsFallback` | 생략 (K-OTP 기본: 켜짐) | `false`면 알림톡만. |
| `ttlSeconds` | K-OTP 기본 180 | 30–600. |
| `maxAttempts` | K-OTP 기본 5 | 1–10. |
| `mode` | `"verify"` | `"signIn"`은 비밀번호 없는 로그인을 옵트인합니다. |
| `text` | `false` | `true`면 [문자 발신 인증(Text)](#문자-발신-인증text-회원가입-전용)을 추가합니다. `mode: "signIn"`과 함께 쓸 수 없습니다. |
| `uniquePhone` | `false` | `phoneNumberHash` 유니크 제약. 로그인 모드에서는 `true`를 쓰세요. |
| `encrypt` | 생략 | 성공 시에만 E.164 번호로 호출됩니다. 암호문이 저장됩니다. |
| `normalizePhone` | 한국 `+82` 헬퍼 | E.164를 반환해야 합니다. |
| `cooldownSeconds` | `60` | 번호당, 발급 성공 이후. `0`이면 끕니다. |
| `rateLimit` | issue 5/60초, verify 10/60초 | Better Auth 경로 제한 (`window`는 초). `false`면 해당 규칙을 뺍니다. Text 경로에도 같은 규칙을 따로 세어 적용합니다. |
| `onVerified` | 생략 | `{ user, phoneHash, phone, mode }`. `phone`을 로그하지 마세요. |
| `fetch` | `globalThis.fetch` | 테스트, 프록시. |
| `signIn.getTempEmail` | `${hash}@users.phone.k-otp.invalid` | 받을 수 있는 메일이 아닙니다. |
| `signIn.getTempName` | `K-OTP user` | 이름에 번호가 들어가지 않습니다. |

## 문자 발신 인증(Text): 회원가입 전용

K-OTP Text는 코드를 보내지 않습니다. 이용자가 자신의 휴대폰에서 짧은 문자를
보내면 K-OTP가 발신번호를 확인합니다. 기본은 꺼져 있습니다.

```ts
// 서버
kotp({
  secretKey: process.env.KOTP_SECRET_KEY!, // 라이브 sk_ 키
  hashSecret: process.env.KOTP_HASH_SECRET!,
  text: true,
})

// 클라이언트: kOtp.text의 타입을 추가합니다
kotpClient({ text: true })
```

| 메서드 | 경로 | 본문 | 클라이언트 |
| --- | --- | --- | --- |
| POST | `/k-otp/text/issue` | `{ phoneNumber }` | `authClient.kOtp.text.issue({ phoneNumber })` |
| POST | `/k-otp/text/verify` | `{}` | `authClient.kOtp.text.verify()` |

```ts
const { data } = await authClient.kOtp.text.issue({ phoneNumber });
if (data?.message) {
  // 이용자가 expiresAt 전에 destination으로 body를 그대로 보냅니다.
  showInstructions(data.message.destination, data.message.body, data.expiresAt);
}

// 이용자가 문자를 보냈다고 하면:
const result = await authClient.kOtp.text.verify();
if (result.data?.verified) {
  // 코드로 인증했을 때처럼 사용자에게 인증된 휴대폰 번호가 저장됩니다.
} else if (result.data?.senderMismatch) {
  // "다른 번호에서 문자가 왔어요. 입력한 번호의 휴대폰에서 보내 주세요."
} else if (result.data) {
  // 아직 도착하지 않았습니다. 오류가 아니므로 버튼을 다시 누르게 하세요.
}
```

필요한 것:

- `otp:text:issue`, `otp:text:verify` 권한이 있는 라이브 `sk_` 키(기본 권한에는
  포함되지 않습니다)와 발송 서비스명이 승인된 앱. Text에는 테스트 모드가 없습니다.
  `sk_test_` 키를 쓰면 두 경로가 `KOTP_TEXT_LIVE_KEY_REQUIRED`로 응답하고, 코드
  인증은 그대로 동작합니다.
- 크레딧과 별도인 Text 선불 잔액. 처음 확인에 성공할 때 1건을 씁니다.
- 한국 휴대폰 번호(010과 숫자 8자리).

사용 규칙:

- K-OTP는 Text를 회원가입에만 허용합니다. 로그인한 상태로 가입을 마치는 사용자가
  대상입니다. 로그인, 비밀번호 재설정, 결제 승인에는 쓰지 마세요. `text`를
  `mode: "signIn"`과 함께 쓰면 `kotp()`가 오류를 던집니다.
- 보낼 문구 옆에 서비스 이름과 목적을 표시하고, 다른 곳에서 받은 코드는 보내지
  말라고 안내하세요.
- 어느 번호에서 문자를 보냈는지 확인할 뿐이며, 본인인증(실명 확인)이 아닙니다.
- 이용자가 요청할 때만 확인하세요. 자동으로 반복 조회하지 마세요.

문자는 180초 안에 도착해야 하고, `verify`는 도착 후 600초 안에 호출해야 합니다.
`expiresAt` 전에 같은 번호로 `issue`를 다시 호출하면(페이지 새로고침 등) 재발급
대기 없이 같은 문구를 돌려줍니다. 문자가 이미 도착했다면 `message`가 `null`이므로
바로 `verify`를 호출하세요. 끝난 확인을 다시 호출해도 `verified: true`를 돌려주며,
`onVerified`는 한 번만 실행됩니다.

`senderMismatch: true`는 정확한 코드가 제시간에 도착했지만 입력한 번호가 아닌 다른
번호에서 왔다는 뜻입니다. `expiresAt` 전이면 같은 문구를 맞는 휴대폰에서 보내 그대로
확인할 수 있고, 잔액은 쓰지 않습니다. 시간이 지나면 `KOTP_TEXT_EXPIRED`에 같은 필드가
붙으니 새 문구를 받아 맞는 휴대폰에서 보내게 하세요. 어느 번호에서 왔는지는 알려
주지 않습니다. K-OTP API 2.8.0부터 제공합니다.

`verify`는 사용자가 마지막으로 입력한 번호를 확인합니다. `uniquePhone`, `encrypt`,
`onVerified`, 재발급 대기 시간은 코드 인증과 같습니다. 대기 시간은 방식별로 따로
세므로, 코드가 도착하지 않아도 바로 Text로 바꿀 수 있습니다.

| `error.code` | HTTP | 할 일 |
| --- | --- | --- |
| `KOTP_TEXT_EXPIRED` | 400 | 시간이 지났습니다. `issue`를 다시 호출하세요. |
| `KOTP_NOT_FOUND` | 404 | K-OTP에 요청이 더 이상 없습니다. `issue`를 다시 호출하세요. |
| `KOTP_PENDING_ISSUE_NOT_FOUND` | 404 | 이 사용자가 시작한 Text가 없습니다. `issue`를 호출하세요. |
| `KOTP_TEXT_BALANCE_EXHAUSTED` | 402 | Text 잔액을 충전한 뒤 같은 호출을 반복하세요. |
| `KOTP_UNAVAILABLE` | 503 | `retryable: true`. 잠시 후 같은 호출을 반복하세요. |
| `KOTP_RATE_LIMITED` | 429 | `retryAfter`초 기다리세요. |
| `KOTP_FORBIDDEN` | 403 | 키 권한과 발송 서비스명 승인을 확인하세요. |
| `KOTP_TEXT_LIVE_KEY_REQUIRED` | 403 | 라이브 키를 쓰세요. |
| `KOTP_TEXT_PHONE_UNSUPPORTED` | 400 | 한국 휴대폰 번호가 아닙니다. |

K-OTP Once는 연결할 사용자나 휴대폰 번호가 없어 이 플러그인에 포함하지 않습니다.
`@k-otp/sdk/server`를 쓰세요.

## 로그인 모드

```ts
kotp({
  secretKey: process.env.KOTP_SECRET_KEY!,
  hashSecret: process.env.KOTP_HASH_SECRET!,
  mode: "signIn",
  uniquePhone: true,
})
```

기본은 꺼져 있습니다. 트레이드오프:

- 전화번호는 안정적인 신원이 아닙니다. 통신사가 번호를 재할당합니다. 나중에
  그 번호를 받은 사람이 계정에 로그인할 수 있으므로, 이메일·패스키 같은
  추가 확인이나 전화 신뢰 만료를 직접 두어야 합니다.
- 복구용 이메일이 없습니다. 저장되는 이메일은 해시에서 만든 합성 주소
  (`…@users.phone.k-otp.invalid`)이며 전송되지 않습니다. `emailVerified`는
  false입니다.
- `uniquePhone: true`를 켜세요. 없으면 같은 해시를 가진 행이 둘일 때
  `KOTP_PHONE_AMBIGUOUS`로 실패합니다.
- 대기 발급의 소유는 세션이 아니라 httpOnly 서명 쿠키 (`kotp_pending`)입니다.
  쿠키만으로는 코드를 알 수 없고, 검증에는 K-OTP가 보낸 코드가 필요합니다.

`verify` 모드는 사용자를 만들지 않습니다. 계정이 이미 있을 때 쓰세요.

## 스키마

플러그인을 넣은 뒤 Better Auth CLI로 마이그레이션을 생성하세요.

```bash
npx auth@1.7.30 generate
```

Better Auth 버전에 맞는 CLI를 사용하세요. 내장 Kysely 어댑터(SQLite 포함)에서는 `npx auth@1.7.30 migrate`로 적용합니다. Prisma와 Drizzle은 생성된 스키마에 해당 ORM의 마이그레이션 도구를 사용하세요.

사용자 필드 (`input: false`, 클라이언트가 직접 넣을 수 없음):

| 필드 | 저장 | 세션 응답 |
| --- | --- | --- |
| `phoneNumberHash` | `phone:` + E.164의 HMAC-SHA256 hex (`hashSecret`) | 예 |
| `phoneVerifiedAt` | 날짜 | 예 |
| `phoneNumberEncrypted` | `encrypt`를 넘긴 경우에만 | 아니오 |

`uniquePhone: true`는 `phoneNumberHash`에 유니크 제약을 둡니다. 미인증
사용자는 해시가 null이라 충돌하지 않습니다. `uniquePhone`을 바꾸면 생성되는
마이그레이션도 바뀝니다.

대기 발급은 `kotpIssue` 테이블입니다 (`issueId`, `phoneHash`, `userId`,
`ownerTokenHash`, `idempotencyKey`, `purpose`, `status`, `expiresAt`,
`createdAt`, 그리고 짧은 `phoneSeal`). seal은 정규화된 번호를 `hashSecret`으로
AES-GCM한 값이라, 평문 컬럼 없이 verify 시점에 `encrypt` / `onVerified`를
호출할 수 있습니다. 행이 소비되거나 실패하면 지워지고, 어떤 엔드포인트도
반환하지 않습니다.

`text: true`에는 마이그레이션이 필요 없습니다. Text는 같은 테이블에서 별도의
`status` 값(`text_unknown`, `text_issued`, `text_failed`, `text_consumed`)을
쓰므로, 코드로 Text를 완료하거나 문자로 코드를 완료할 수 없습니다. 보낼 문구는
저장하지 않습니다.

앱이 저장한 암호문 읽기:

```ts
import { readEncryptedPhone } from "@k-otp/better-auth";

const phone = await readEncryptedPhone(user, decrypt);
```

`hashPhoneNumber(e164, hashSecret)`는 `phoneNumberHash`와 같습니다.
`normalizeKoreanE164`가 기본 정규화입니다 (`010-1234-5678`,
`+82 10 1234 5678` → `+821012345678`).

## 개인정보

기본은 해시만 저장하세요. 원문을 남기려면 `encrypt`를 넘기고, 전화번호에 대한
적법한 근거(한국에서는 개인정보 보호법상 동의 또는 다른 근거)가 있을 때만
하세요.

발송 구간의 처리자는 K-OTP, 카카오(알림톡), SMS 대체 통신사입니다. 이를
고지하세요. K-OTP는 번호를 해시로만 저장하고 코드를 반환하지 않습니다. 이
플러그인도 같습니다. 요청 본문을 로그하지 마세요. `hashSecret`은 충분히
길어야 합니다. 시크릿이 유출되면 해시 컬럼으로 한국 휴대폰 번호 대역을
전수 대조할 수 있습니다.

Text를 쓰면 K-OTP가 이용자가 보낸 문자와 발신번호를 받습니다. 이것도 고지하세요.

테스트 키 (`sk_test_`)는 문자를 보내지 않고 크레딧을 쓰지 않습니다.
[테스트 모드](https://k-otp.dev/docs/guides/test-mode)를 보세요.

## Workers

[docs/workers.md](./docs/workers.md). Wrangler는 `@k-otp/sdk/server`를
`workerd` 조건으로 해석하므로 실제 클라이언트가 로드됩니다.

## 알림을 걸 오류

`KOTP_CREDITS_EXHAUSTED`(HTTP 402)는 조직 지갑이 발송할 수 없다는 뜻입니다.
`KOTP_TEXT_BALANCE_EXHAUSTED`(HTTP 402)는 별도인 Text 잔액이 비었다는 뜻입니다.
`KOTP_UNAVAILABLE`(`retryable: true`)는 결과가 불명확할 수 있습니다. `issue`를
다시 호출하세요. 멱등 키는 플러그인이 보관하므로 직접 만들지 마세요.

## 배포

메인테이너: [docs/releasing.md](./docs/releasing.md). Release 워크플로는
npm Trusted Publishing(OIDC)으로 provenance와 함께 게시합니다.

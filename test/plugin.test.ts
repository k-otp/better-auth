import { describe, expect, test } from "bun:test";
import {
  hashPhoneNumber,
  type KotpOptions,
  kotp,
  normalizeKoreanE164,
} from "@k-otp/better-auth";
import { kotpClient } from "@k-otp/better-auth/client";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createAuthClient } from "better-auth/client";

const AUTH_SECRET =
  "better-auth-secret-that-is-long-enough-for-validation-test";
const HASH_SECRET = "test-hash-secret";
const API_KEY = "sk_test_plugin_key";
const PHONE = "010-1234-5678";
const E164 = "+821012345678";
const CODE = "654321";

const ISSUE = {
  issueId: "0192f3c4-8b7a-7c3e-9a51-2f4d6e8b1a90",
  expiresAt: "2026-10-26T00:03:00.000Z",
  attemptsRemaining: 5,
  queuedAt: "2026-10-26T00:00:00.000Z",
};

type Call = {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
};

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const errorEnvelope = (
  status: number,
  code: string,
  message: string,
  data?: unknown,
): Response =>
  json(status, {
    defined: true,
    code,
    status,
    message,
    ...(data === undefined ? {} : { data }),
  });

type FetchImpl = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

const mockFetch = (
  handler: (call: Call) => Response | Promise<Response>,
): { fetch: FetchImpl; calls: Call[] } => {
  const calls: Call[] = [];
  const fetchImpl: FetchImpl = async (input, init) => {
    const request = new Request(input, init);
    const text = await request.text();
    const call: Call = {
      url: request.url,
      method: request.method,
      headers: request.headers,
      body: text ? JSON.parse(text) : undefined,
    };
    calls.push(call);
    return handler(call);
  };
  return { fetch: fetchImpl, calls };
};

const successFetch = (): { fetch: FetchImpl; calls: Call[] } =>
  mockFetch((call) => {
    if (call.url.endsWith("/issue")) return json(200, ISSUE);
    if (call.url.endsWith("/verify")) {
      return json(200, {
        issueId: ISSUE.issueId,
        verified: true,
        attemptsRemaining: 4,
        expiresAt: ISSUE.expiresAt,
        verifiedAt: "2026-10-26T00:01:00.000Z",
      });
    }
    return errorEnvelope(404, "NOT_FOUND", "missing");
  });

type HandlerAuth = {
  handler: (request: Request) => Promise<Response>;
};

const cookieJar = (auth: HandlerAuth): FetchImpl => {
  const jar = new Map<string, string>();
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("origin", "http://localhost:3000");
    const stored = [...jar.entries()]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
    if (stored) {
      const existing = headers.get("cookie");
      headers.set("cookie", existing ? `${existing}; ${stored}` : stored);
    }
    const response = await auth.handler(
      new Request(input, { ...init, headers }),
    );
    const setCookies =
      typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [];
    for (const raw of setCookies) {
      const pair = raw.split(";")[0];
      if (!pair) continue;
      const eq = pair.indexOf("=");
      if (eq < 1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (/max-age=0/i.test(raw)) jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  };
};

/** A client with its own cookies, so each one is a separate person. */
const connect = (auth: HandlerAuth) =>
  createAuthClient({
    baseURL: "http://localhost:3000/api/auth",
    plugins: [kotpClient({ text: true })],
    fetchOptions: { customFetchImpl: cookieJar(auth) },
  });

const boot = (options: Partial<KotpOptions> & { fetch: FetchImpl }) => {
  const db: Record<string, unknown[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
    kotpIssue: [],
  };
  const auth = betterAuth({
    baseURL: "http://localhost:3000",
    secret: AUTH_SECRET,
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true },
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    trustedOrigins: ["http://localhost:3000"],
    plugins: [
      kotp({
        secretKey: API_KEY,
        hashSecret: HASH_SECRET,
        cooldownSeconds: 0,
        ...options,
      }),
    ],
  });
  return { auth, client: connect(auth), db };
};

const signUp = async (
  client: Pick<ReturnType<typeof connect>, "signUp">,
  email: string,
) => {
  const result = await client.signUp.email({
    email,
    password: "password1234",
    name: "Tester",
  });
  expect(result.error).toBeNull();
  return result.data;
};

describe("normalizeKoreanE164", () => {
  test("canonicalizes Korean spellings and passes international E.164 through", () => {
    expect(normalizeKoreanE164("010-1234-5678")).toBe(E164);
    expect(normalizeKoreanE164("01012345678")).toBe(E164);
    expect(normalizeKoreanE164("+82 10 1234 5678")).toBe(E164);
    expect(normalizeKoreanE164("821012345678")).toBe(E164);
    expect(normalizeKoreanE164("+82 010-1234-5678")).toBe(E164);
    expect(normalizeKoreanE164("+1 415 555 2671")).toBe("+14155552671");
  });

  test("rejects empty and non-numeric input without echoing it", () => {
    expect(() => normalizeKoreanE164("   ")).toThrow(
      "Phone number could not be normalized to E.164.",
    );
    expect(() => normalizeKoreanE164("not-a-number")).toThrow(
      /normalized to E\.164/,
    );
  });
});

describe("hashPhoneNumber", () => {
  test("is HMAC-SHA256 of phone: plus the E.164 number", async () => {
    expect(await hashPhoneNumber(E164, HASH_SECRET)).toBe(
      "c3b7cfa7b50e604f9c9c732a5a2c4fffd3952013e147a30062a428978a7ed0a4",
    );
  });
});

describe("kotp plugin", () => {
  test("issue never returns a code and sends a UUID idempotency key", async () => {
    const { fetch, calls } = successFetch();
    const { client } = boot({ fetch });
    await signUp(client, "a@example.com");
    const issued = await client.kOtp.issue({ phoneNumber: PHONE });
    expect(issued.error).toBeNull();
    const data = issued.data;
    expect(data?.issueId).toBe(ISSUE.issueId);
    expect(data?.attemptsRemaining).toBe(ISSUE.attemptsRemaining);
    expect(new Date(data?.expiresAt ?? 0).toISOString()).toBe(ISSUE.expiresAt);
    expect(new Date(data?.queuedAt ?? 0).toISOString()).toBe(ISSUE.queuedAt);
    expect(data).not.toHaveProperty("code");
    expect(JSON.stringify(data)).not.toContain(PHONE);
    expect(JSON.stringify(data)).not.toContain(E164);
    expect(JSON.stringify(data)).not.toContain(CODE);
    const key = calls[0]?.headers.get("idempotency-key");
    expect(key).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(calls[0]?.body).toMatchObject({
      idempotencyKey: key,
      phoneNumber: E164,
      purpose: "phone_verify",
    });
    expect(calls[0]?.headers.get("authorization")).toBe(`Bearer ${API_KEY}`);
  });

  test("verify success sets the hash and verified-at, not ciphertext", async () => {
    const { fetch } = successFetch();
    const { auth, client } = boot({ fetch });
    await signUp(client, "a@example.com");
    expect((await client.kOtp.issue({ phoneNumber: PHONE })).error).toBeNull();
    const verified = await client.kOtp.verify({ code: CODE });
    expect(verified.error).toBeNull();
    expect(verified.data?.verified).toBe(true);
    expect(verified.data).not.toHaveProperty("code");
    const ctx = await auth.$context;
    const user = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "user",
      where: [{ field: "email", value: "a@example.com" }],
    });
    expect(user?.phoneNumberHash).toBe(
      await hashPhoneNumber(E164, HASH_SECRET),
    );
    expect(user?.phoneVerifiedAt).toBeTruthy();
    expect(user?.phoneNumberEncrypted ?? null).toBeNull();
    const pending = await ctx.adapter.findMany<Record<string, unknown>>({
      model: "kotpIssue",
      where: [{ field: "status", value: "consumed" }],
    });
    expect(pending[0]?.phoneSeal ?? null).toBeNull();
    expect(JSON.stringify(pending)).not.toContain(PHONE);
    expect(JSON.stringify(pending)).not.toContain(E164);
  });

  test("encrypt runs only when provided", async () => {
    let calls = 0;
    const { fetch } = successFetch();
    const { auth, client } = boot({
      fetch,
      encrypt: async (phone) => {
        calls += 1;
        expect(phone).toBe(E164);
        return "enc-v1";
      },
    });
    await signUp(client, "enc@example.com");
    expect((await client.kOtp.issue({ phoneNumber: PHONE })).error).toBeNull();
    expect(calls).toBe(0);
    expect((await client.kOtp.verify({ code: CODE })).error).toBeNull();
    expect(calls).toBe(1);
    const ctx = await auth.$context;
    const user = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "user",
      where: [{ field: "email", value: "enc@example.com" }],
    });
    expect(user?.phoneNumberEncrypted).toBe("enc-v1");
  });

  test("maps mismatch, expired and max attempts", async () => {
    const cases = [
      ["MISMATCH", "KOTP_CODE_MISMATCH"],
      ["EXPIRED", "KOTP_EXPIRED"],
      ["MAX_ATTEMPTS", "KOTP_MAX_ATTEMPTS"],
    ] as const;
    for (const [reasonCode, errorCode] of cases) {
      const { fetch } = mockFetch((call) => {
        if (call.url.endsWith("/issue")) return json(200, ISSUE);
        return json(200, {
          issueId: ISSUE.issueId,
          verified: false,
          reasonCode,
          attemptsRemaining: 0,
          expiresAt: ISSUE.expiresAt,
        });
      });
      const { client } = boot({ fetch });
      await signUp(client, `${reasonCode.toLowerCase()}@example.com`);
      expect(
        (await client.kOtp.issue({ phoneNumber: PHONE })).error,
      ).toBeNull();
      const verified = await client.kOtp.verify({ code: CODE });
      expect(verified.data).toBeNull();
      expect(verified.error?.code).toBe(errorCode);
    }
  });

  test("enforces session ownership of the pending issue", async () => {
    const { fetch, calls } = successFetch();
    const db: Record<string, unknown[]> = {
      user: [],
      session: [],
      account: [],
      verification: [],
      kotpIssue: [],
    };
    const auth = betterAuth({
      baseURL: "http://localhost:3000",
      secret: AUTH_SECRET,
      database: memoryAdapter(db),
      emailAndPassword: { enabled: true },
      rateLimit: { enabled: false },
      trustedOrigins: ["http://localhost:3000"],
      plugins: [
        kotp({
          secretKey: API_KEY,
          hashSecret: HASH_SECRET,
          fetch,
          cooldownSeconds: 0,
        }),
      ],
    });
    const clientA = createAuthClient({
      baseURL: "http://localhost:3000/api/auth",
      plugins: [kotpClient()],
      fetchOptions: { customFetchImpl: cookieJar(auth) },
    });
    const clientB = createAuthClient({
      baseURL: "http://localhost:3000/api/auth",
      plugins: [kotpClient()],
      fetchOptions: { customFetchImpl: cookieJar(auth) },
    });
    await signUp(clientA, "owner-a@example.com");
    await signUp(clientB, "owner-b@example.com");
    expect((await clientA.kOtp.issue({ phoneNumber: PHONE })).error).toBeNull();
    const before = calls.filter((call) => call.url.endsWith("/verify")).length;
    const stolen = await clientB.kOtp.verify({ code: CODE });
    expect(stolen.error?.code).toBe("KOTP_PENDING_ISSUE_NOT_FOUND");
    expect(calls.filter((call) => call.url.endsWith("/verify")).length).toBe(
      before,
    );
    const ctx = await auth.$context;
    const owner = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "user",
      where: [{ field: "email", value: "owner-a@example.com" }],
    });
    expect(owner?.phoneVerifiedAt ?? null).toBeNull();
  });

  test("cooldown blocks a second issue for the same number", async () => {
    const { fetch, calls } = successFetch();
    const { client } = boot({ fetch, cooldownSeconds: 60 });
    await signUp(client, "cool@example.com");
    expect((await client.kOtp.issue({ phoneNumber: PHONE })).error).toBeNull();
    const again = await client.kOtp.issue({ phoneNumber: "01012345678" });
    expect(again.error?.code).toBe("KOTP_COOLDOWN");
    expect(again.error?.status).toBe(429);
    expect(calls.filter((call) => call.url.endsWith("/issue"))).toHaveLength(1);
  });

  test("maps HTTP 402 to KOTP_CREDITS_EXHAUSTED", async () => {
    const { fetch } = mockFetch(() =>
      errorEnvelope(402, "PAYMENT_REQUIRED", "Insufficient credit", {
        code: "INSUFFICIENT_CREDIT",
      }),
    );
    const { auth, client } = boot({ fetch });
    await signUp(client, "credits@example.com");
    const issued = await client.kOtp.issue({ phoneNumber: PHONE });
    expect(issued.error?.code).toBe("KOTP_CREDITS_EXHAUSTED");
    expect(issued.error?.status).toBe(402);
    const ctx = await auth.$context;
    const user = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "user",
      where: [{ field: "email", value: "credits@example.com" }],
    });
    expect(user?.phoneNumberHash ?? null).toBeNull();
  });

  test("network and 5xx errors are retryable and reuse the idempotency key", async () => {
    let mode: "throw" | "503" | "ok" = "throw";
    const { fetch, calls } = mockFetch((call) => {
      if (!call.url.endsWith("/issue")) {
        return errorEnvelope(404, "NOT_FOUND", "missing");
      }
      if (mode === "throw") throw new TypeError("network down");
      if (mode === "503") {
        return errorEnvelope(503, "SERVICE_UNAVAILABLE", "try later");
      }
      return json(200, ISSUE);
    });
    const { client } = boot({ fetch });
    await signUp(client, "retry@example.com");
    const first = await client.kOtp.issue({ phoneNumber: PHONE });
    expect(first.error?.code).toBe("KOTP_UNAVAILABLE");
    expect(first.error?.status).toBe(503);
    expect(first.error).toMatchObject({ retryable: true });
    mode = "503";
    const second = await client.kOtp.issue({ phoneNumber: PHONE });
    expect(second.error?.code).toBe("KOTP_UNAVAILABLE");
    mode = "ok";
    const third = await client.kOtp.issue({ phoneNumber: PHONE });
    expect(third.error).toBeNull();
    const keys = calls.map((call) => call.headers.get("idempotency-key"));
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
  });

  test("signIn mode creates a user and a session", async () => {
    const seen: string[] = [];
    const { fetch } = successFetch();
    const { client } = boot({
      fetch,
      mode: "signIn",
      onVerified: ({ phone, phoneHash, mode }) => {
        seen.push(`${mode}:${phoneHash}:${phone}`);
      },
    });
    const issued = await client.kOtp.issue({ phoneNumber: PHONE });
    expect(issued.error).toBeNull();
    expect(issued.data).not.toHaveProperty("code");
    const verified = await client.kOtp.verify({ code: CODE });
    expect(verified.error).toBeNull();
    expect(verified.data?.verified).toBe(true);
    const session = await client.getSession();
    expect(session.data?.user.email).toMatch(/@users\.phone\.k-otp\.invalid$/);
    expect(session.data?.user.phoneNumberHash).toBe(
      await hashPhoneNumber(E164, HASH_SECRET),
    );
    expect(session.data?.user.phoneVerifiedAt).toBeTruthy();
    expect(session.data?.user.name).toBe("K-OTP user");
    expect(seen).toEqual([
      `signIn:${await hashPhoneNumber(E164, HASH_SECRET)}:${E164}`,
    ]);
  });
});

const LIVE_KEY = "sk_not_a_real_key";
const TEXT_ID = `txt_${"ab".repeat(16)}`;
const TEXT_MESSAGE = { destination: "00000000", body: "K7P4-X9NM" };

const textIssued = (options: { action?: boolean } = {}): Response =>
  json(200, {
    issueId: TEXT_ID,
    receiveExpiresAt: new Date(Date.now() + 180_000).toISOString(),
    ...(options.action === false
      ? {}
      : { action: { type: "compose_text", ...TEXT_MESSAGE } }),
  });

const conflict = (reason: string, more: object = {}): Response =>
  errorEnvelope(409, "CONFLICT", "Conflict", { reason, ...more });

type Reply = () => Response | Promise<Response>;

/** Fake K-OTP. Reassign `text.issue` / `text.verify` to change its answers. */
const bootText = (options: Partial<KotpOptions> = {}) => {
  const text: { issue: Reply; verify: Reply } = {
    issue: () => textIssued(),
    verify: () => json(200, { verified: true }),
  };
  const { fetch, calls } = mockFetch((call) => {
    if (call.url.endsWith("/v1/text/issue")) return text.issue();
    if (call.url.endsWith("/v1/text/verify")) return text.verify();
    if (call.url.endsWith("/v1/issue")) return json(200, ISSUE);
    return json(200, {
      issueId: ISSUE.issueId,
      verified: true,
      attemptsRemaining: 4,
      expiresAt: ISSUE.expiresAt,
    });
  });
  const app = boot({ secretKey: LIVE_KEY, text: true, fetch, ...options });
  const callsTo = (path: string) =>
    calls.filter((call) => new URL(call.url).pathname === `/v1${path}`);
  return {
    ...app,
    text,
    calls,
    callsTo,
    keys: () =>
      callsTo("/text/issue").map((call) => call.headers.get("idempotency-key")),
    rows: () => app.db.kotpIssue as Record<string, unknown>[],
    user: (email: string) =>
      (app.db.user as Record<string, unknown>[]).find(
        (user) => user.email === email,
      ),
  };
};

describe("K-OTP Text", () => {
  test("the person's text verifies the number once", async () => {
    const seen: string[] = [];
    const app = bootText({
      encrypt: () => "enc-v1",
      onVerified: ({ phone, phoneHash, mode }) => {
        seen.push(`${mode}:${phoneHash}:${phone}`);
      },
    });
    await signUp(app.client, "text@example.com");
    const issued = await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    expect(issued.error).toBeNull();
    expect(Object.keys(issued.data ?? {}).sort()).toEqual([
      "expiresAt",
      "message",
    ]);
    expect(issued.data?.message).toEqual(TEXT_MESSAGE);
    expect(JSON.stringify(issued.data)).not.toContain(TEXT_ID);
    const [request] = app.callsTo("/text/issue");
    expect(request?.body).toMatchObject({
      phoneNumber: "01012345678",
      purpose: "signup",
    });
    expect(request?.headers.get("authorization")).toBe(`Bearer ${LIVE_KEY}`);

    const verified = await app.client.kOtp.text.verify();
    expect(verified.error).toBeNull();
    expect(verified.data?.verified).toBe(true);
    expect(app.callsTo("/text/verify")[0]?.body).toEqual({ issueId: TEXT_ID });
    const phoneHash = await hashPhoneNumber(E164, HASH_SECRET);
    const user = app.user("text@example.com");
    expect(user?.phoneNumberHash).toBe(phoneHash);
    expect(user?.phoneVerifiedAt).toBeTruthy();
    expect(user?.phoneNumberEncrypted).toBe("enc-v1");
    expect(app.rows()).toHaveLength(1);
    expect(app.rows()[0]).toMatchObject({
      status: "text_consumed",
      phoneSeal: null,
    });
    expect(JSON.stringify(app.rows())).not.toContain(TEXT_MESSAGE.body);
    expect(JSON.stringify(app.rows())).not.toContain("12345678");

    const again = await app.client.kOtp.text.verify({});
    expect(again.data).toEqual(verified.data);
    expect(app.callsTo("/text/verify")).toHaveLength(1);
    expect(seen).toEqual([`verify:${phoneHash}:${E164}`]);
  });

  test("a code from another number says so and can still be verified", async () => {
    const app = bootText();
    // Anything else K-OTP might add stays on the server.
    app.text.verify = () =>
      json(200, { verified: false, senderMismatch: true, extra: "x" });
    await signUp(app.client, "other@example.com");
    await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    const wrong = await app.client.kOtp.text.verify();
    expect(wrong.error).toBeNull();
    expect(wrong.data).toEqual({ verified: false, senderMismatch: true });
    app.text.verify = () => json(200, { verified: true });
    const right = await app.client.kOtp.text.verify();
    expect(right.data?.verified).toBe(true);
    expect(right.data).not.toHaveProperty("senderMismatch");
  });

  test("a code from another number is still named once the time is over", async () => {
    for (const [more, expected] of [
      [{ senderMismatch: true }, true],
      [{ senderMismatch: "true" }, undefined],
      [{}, undefined],
    ] as const) {
      const app = bootText();
      app.text.verify = () => conflict("receive_expired", more);
      await signUp(app.client, "late@example.com");
      await app.client.kOtp.text.issue({ phoneNumber: PHONE });
      const { error } = await app.client.kOtp.text.verify();
      expect(error?.status).toBe(400);
      expect(error?.code).toBe("KOTP_TEXT_EXPIRED");
      expect((error as { senderMismatch?: unknown }).senderMismatch).toBe(
        expected,
      );
    }
  });

  test("a text that has not arrived is not an error", async () => {
    const app = bootText();
    app.text.verify = () => json(200, { verified: false });
    await signUp(app.client, "wait@example.com");
    await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    for (let i = 0; i < 2; i++) {
      const waiting = await app.client.kOtp.text.verify();
      expect(waiting.error).toBeNull();
      expect(waiting.data).toEqual({ verified: false });
    }
    expect(app.user("wait@example.com")?.phoneVerifiedAt ?? null).toBeNull();
    expect(app.rows()[0]?.status).toBe("text_issued");
    app.text.verify = () => json(200, { verified: true });
    expect((await app.client.kOtp.text.verify()).data?.verified).toBe(true);
    expect(app.user("wait@example.com")?.phoneVerifiedAt).toBeTruthy();
  });

  test("concurrent checks verify once", async () => {
    let notified = 0;
    const app = bootText({
      onVerified: () => {
        notified += 1;
      },
    });
    let waiting = 0;
    let release = () => {};
    const bothArrived = new Promise<void>((resolve) => {
      release = resolve;
    });
    app.text.verify = async () => {
      waiting += 1;
      if (waiting === 2) release();
      await bothArrived;
      return json(200, { verified: true });
    };
    await signUp(app.client, "twice@example.com");
    await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    const results = await Promise.all([
      app.client.kOtp.text.verify(),
      app.client.kOtp.text.verify(),
    ]);
    expect(results.map((result) => result.data?.verified)).toEqual([
      true,
      true,
    ]);
    expect(notified).toBe(1);
  });

  test("needs the session that started it", async () => {
    const app = bootText();
    const other = connect(app.auth);
    expect(
      (await other.kOtp.text.issue({ phoneNumber: PHONE })).error?.code,
    ).toBe("KOTP_SESSION_REQUIRED");
    expect((await other.kOtp.text.verify()).error?.code).toBe(
      "KOTP_SESSION_REQUIRED",
    );
    await signUp(app.client, "owner@example.com");
    await signUp(other, "other@example.com");
    await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    expect((await other.kOtp.text.verify()).error?.code).toBe(
      "KOTP_PENDING_ISSUE_NOT_FOUND",
    );
    expect(app.callsTo("/text/verify")).toHaveLength(0);
    expect(app.user("other@example.com")?.phoneVerifiedAt ?? null).toBeNull();
  });

  test("an attempt that is over needs a new start", async () => {
    const cases = [
      [() => conflict("receive_expired"), "KOTP_TEXT_EXPIRED", 400],
      [() => conflict("confirm_expired"), "KOTP_TEXT_EXPIRED", 400],
      [
        () => errorEnvelope(404, "NOT_FOUND", "Request not found."),
        "KOTP_NOT_FOUND",
        404,
      ],
    ] as const;
    for (const [reply, code, status] of cases) {
      const app = bootText();
      app.text.verify = reply;
      await signUp(app.client, "late@example.com");
      await app.client.kOtp.text.issue({ phoneNumber: PHONE });
      const late = await app.client.kOtp.text.verify();
      expect(late.error).toMatchObject({ code, status });
      expect(app.rows()[0]).toMatchObject({
        status: "text_failed",
        phoneSeal: null,
      });
      expect((await app.client.kOtp.text.verify()).error?.code).toBe(
        "KOTP_PENDING_ISSUE_NOT_FOUND",
      );
      await app.client.kOtp.text.issue({ phoneNumber: PHONE });
      const [first, second] = app.keys();
      expect(second).toBeTruthy();
      expect(second).not.toBe(first);
    }
  });

  test("an empty balance keeps the attempt", async () => {
    const app = bootText();
    await signUp(app.client, "balance@example.com");
    app.text.issue = () => conflict("insufficient_balance");
    const refused = await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    expect(refused.error).toMatchObject({
      code: "KOTP_TEXT_BALANCE_EXHAUSTED",
      status: 402,
    });
    app.text.issue = () => textIssued();
    await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    const [first, second] = app.keys();
    expect(second).toBe(first);

    app.text.verify = () => conflict("insufficient_balance");
    expect((await app.client.kOtp.text.verify()).error?.code).toBe(
      "KOTP_TEXT_BALANCE_EXHAUSTED",
    );
    app.text.verify = () => json(200, { verified: true });
    expect((await app.client.kOtp.text.verify()).data?.verified).toBe(true);
  });

  test("an unknown outcome is retried with the same key", async () => {
    const app = bootText({ cooldownSeconds: 60 });
    await signUp(app.client, "unknown@example.com");
    const replies: Reply[] = [
      () => {
        throw new TypeError("network down");
      },
      () => errorEnvelope(500, "INTERNAL_SERVER_ERROR", "error"),
      () =>
        errorEnvelope(503, "SERVICE_UNAVAILABLE", "paused", {
          reason: "service_paused",
        }),
    ];
    for (const reply of replies) {
      app.text.issue = reply;
      const failed = await app.client.kOtp.text.issue({ phoneNumber: PHONE });
      expect(failed.error).toMatchObject({
        code: "KOTP_UNAVAILABLE",
        status: 503,
        retryable: true,
      });
    }
    app.text.issue = () => textIssued();
    const issued = await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    expect(issued.data?.message).toEqual(TEXT_MESSAGE);
    expect(app.keys()).toHaveLength(4);
    expect(new Set(app.keys()).size).toBe(1);
    expect(app.rows()).toHaveLength(1);

    app.text.verify = replies[0] as Reply;
    expect((await app.client.kOtp.text.verify()).error).toMatchObject({
      code: "KOTP_UNAVAILABLE",
      retryable: true,
    });
    app.text.verify = () => json(200, { verified: true });
    expect((await app.client.kOtp.text.verify()).data?.verified).toBe(true);
  });

  test("a reload shows the same message until the text arrives", async () => {
    const app = bootText({ cooldownSeconds: 60 });
    await signUp(app.client, "reload@example.com");
    const first = await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    const reload = await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    expect(reload.data?.message).toEqual(first.data?.message);
    app.text.issue = () => textIssued({ action: false });
    const arrived = await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    expect(arrived.error).toBeNull();
    expect(arrived.data?.message).toBeNull();
    expect(new Set(app.keys()).size).toBe(1);
    expect(app.rows()).toHaveLength(1);
    expect((await app.client.kOtp.text.verify()).data?.verified).toBe(true);

    // Once it is verified, another start is a new attempt.
    expect(
      (await app.client.kOtp.text.issue({ phoneNumber: PHONE })).error?.code,
    ).toBe("KOTP_COOLDOWN");

    const other = connect(app.auth);
    await signUp(other, "same-number@example.com");
    const blocked = await other.kOtp.text.issue({ phoneNumber: PHONE });
    expect(blocked.error).toMatchObject({ code: "KOTP_COOLDOWN", status: 429 });
  });

  test("a recovered attempt nobody saw starts over", async () => {
    const app = bootText();
    await signUp(app.client, "lost@example.com");
    app.text.issue = () => {
      throw new TypeError("network down");
    };
    await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    app.text.issue = () => textIssued({ action: false });
    expect(
      (await app.client.kOtp.text.issue({ phoneNumber: PHONE })).error?.code,
    ).toBe("KOTP_TEXT_EXPIRED");
    app.text.issue = () => textIssued();
    const fresh = await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    expect(fresh.data?.message).toEqual(TEXT_MESSAGE);
    const [first, second, third] = app.keys();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  test("the last number entered is the one that is checked", async () => {
    const other = "010-8765-4321";
    const app = bootText();
    const ids = ["a", "b", "c"].map((digit) => `txt_${digit.repeat(32)}`);
    let next = 0;
    const start = async (phoneNumber: string) => {
      const result = await app.client.kOtp.text.issue({ phoneNumber });
      // Rows are ordered by time, so keep them apart.
      await new Promise((resolve) => setTimeout(resolve, 5));
      return result;
    };
    await signUp(app.client, "typo@example.com");
    app.text.issue = () => {
      throw new TypeError("network down");
    };
    await start(PHONE);
    app.text.issue = async () =>
      json(200, { ...(await textIssued().json()), issueId: ids[next++] });
    await start(other);
    app.text.verify = () => json(200, { verified: false });
    await start(PHONE); // the first try again, now the latest
    await app.client.kOtp.text.verify();
    await start(other); // its earlier text is no longer the latest
    app.text.verify = () => json(200, { verified: true });
    expect((await app.client.kOtp.text.verify()).data?.verified).toBe(true);
    // Older attempts still wait, but the finished one answers a repeat.
    expect((await app.client.kOtp.text.verify()).data?.verified).toBe(true);
    expect(app.callsTo("/text/verify").map((call) => call.body)).toEqual([
      { issueId: ids[1] },
      { issueId: ids[2] },
    ]);
    const [first, second, third, fourth] = app.keys();
    expect(third).toBe(first);
    expect(new Set([first, second, fourth]).size).toBe(3);
    expect(app.user("typo@example.com")?.phoneNumberHash).toBe(
      await hashPhoneNumber("+821087654321", HASH_SECRET),
    );
  });

  test("a code and a text never complete each other", async () => {
    const app = bootText({ cooldownSeconds: 60 });
    const other = connect(app.auth);
    await signUp(app.client, "code@example.com");
    await signUp(other, "text@example.com");
    expect(
      (await app.client.kOtp.issue({ phoneNumber: PHONE })).error,
    ).toBeNull();
    expect((await app.client.kOtp.text.verify()).error?.code).toBe(
      "KOTP_PENDING_ISSUE_NOT_FOUND",
    );
    expect(app.callsTo("/text/verify")).toHaveLength(0);

    // The code's cooldown does not block a text for the same number.
    expect(
      (await other.kOtp.text.issue({ phoneNumber: PHONE })).error,
    ).toBeNull();
    expect((await other.kOtp.verify({ code: CODE })).error?.code).toBe(
      "KOTP_PENDING_ISSUE_NOT_FOUND",
    );
    expect(app.callsTo("/verify")).toHaveLength(0);
    expect((await other.kOtp.text.verify()).data?.verified).toBe(true);
    // Nor does a finished text answer for a code.
    expect((await other.kOtp.verify({ code: CODE })).error?.code).toBe(
      "KOTP_PENDING_ISSUE_NOT_FOUND",
    );

    // With both waiting for one person, each check uses its own.
    await app.client.kOtp.text.issue({ phoneNumber: "010-8765-4321" });
    expect((await app.client.kOtp.verify({ code: CODE })).error).toBeNull();
    expect(app.callsTo("/verify").map((call) => call.body)).toEqual([
      { issueId: ISSUE.issueId, code: CODE },
    ]);
    expect(app.rows().map((row) => row.status)).toEqual([
      "consumed",
      "text_consumed",
      "text_issued",
    ]);
  });

  test("a number taken meanwhile is refused before the balance is used", async () => {
    const app = bootText({ uniquePhone: true });
    const other = connect(app.auth);
    await signUp(app.client, "first@example.com");
    await signUp(other, "second@example.com");
    await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    await other.kOtp.text.issue({ phoneNumber: PHONE });
    expect((await other.kOtp.text.verify()).data?.verified).toBe(true);
    expect((await app.client.kOtp.text.verify()).error?.code).toBe(
      "KOTP_PHONE_IN_USE",
    );
    expect(app.callsTo("/text/verify")).toHaveLength(1);
  });

  test("a failing encrypt hook leaves the attempt usable", async () => {
    let broken = true;
    const app = bootText({
      encrypt: () => {
        if (broken) throw new Error("kms down");
        return "enc-v1";
      },
    });
    await signUp(app.client, "kms@example.com");
    await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    expect((await app.client.kOtp.text.verify()).error?.code).toBe(
      "KOTP_ENCRYPT_FAILED",
    );
    expect(app.user("kms@example.com")?.phoneVerifiedAt ?? null).toBeNull();
    broken = false;
    expect((await app.client.kOtp.text.verify()).data?.verified).toBe(true);
  });

  test("a finished check does not outlive the app's own reset", async () => {
    const app = bootText();
    await signUp(app.client, "reset@example.com");
    await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    await app.client.kOtp.text.verify();
    const user = app.user("reset@example.com");
    if (user) user.phoneVerifiedAt = null;
    expect((await app.client.kOtp.text.verify()).error?.code).toBe(
      "KOTP_PENDING_ISSUE_NOT_FOUND",
    );
  });

  test("a refused key or a rate limit keeps instructions already shown", async () => {
    const app = bootText();
    await signUp(app.client, "scope@example.com");
    const forbidden = () => errorEnvelope(403, "FORBIDDEN", "Forbidden");
    app.text.issue = forbidden;
    expect(
      (await app.client.kOtp.text.issue({ phoneNumber: PHONE })).error,
    ).toMatchObject({ code: "KOTP_FORBIDDEN", status: 403 });
    expect(app.rows()[0]).toMatchObject({
      status: "text_failed",
      phoneSeal: null,
    });
    app.text.issue = () => textIssued();
    await app.client.kOtp.text.issue({ phoneNumber: PHONE });
    app.text.verify = forbidden;
    expect((await app.client.kOtp.text.verify()).error?.code).toBe(
      "KOTP_FORBIDDEN",
    );
    app.text.verify = () =>
      errorEnvelope(429, "TOO_MANY_REQUESTS", "slow down", {
        limit: "perIssue",
        policy: "platform",
        retryAfterMs: 3000,
      });
    expect((await app.client.kOtp.text.verify()).error).toMatchObject({
      code: "KOTP_RATE_LIMITED",
      retryAfter: 3,
    });
    app.text.verify = () => json(200, { verified: true });
    expect((await app.client.kOtp.text.verify()).data?.verified).toBe(true);
  });

  test("refuses what Text does not support", async () => {
    const app = bootText();
    await signUp(app.client, "unsupported@example.com");
    for (const phoneNumber of ["+1 415 555 2671", "02-1234-5678"]) {
      expect(
        (await app.client.kOtp.text.issue({ phoneNumber })).error?.code,
      ).toBe("KOTP_TEXT_PHONE_UNSUPPORTED");
    }
    expect(app.calls).toHaveLength(0);
    app.text.issue = () =>
      json(200, {
        issueId: TEXT_ID,
        receiveExpiresAt: new Date(Date.now() + 180_000).toISOString(),
        action: { type: "simulate" },
      });
    expect(
      (await app.client.kOtp.text.issue({ phoneNumber: PHONE })).error?.code,
    ).toBe("KOTP_REJECTED");
    expect(app.rows()[0]?.status).toBe("text_failed");
  });

  test("a test key is refused before anything is stored or sent", async () => {
    const app = bootText({ secretKey: API_KEY });
    await signUp(app.client, "testkey@example.com");
    for (const result of [
      await app.client.kOtp.text.issue({ phoneNumber: PHONE }),
      await app.client.kOtp.text.verify(),
    ]) {
      expect(result.error).toMatchObject({
        code: "KOTP_TEXT_LIVE_KEY_REQUIRED",
        status: 403,
      });
    }
    expect(app.calls).toHaveLength(0);
    expect(app.rows()).toHaveLength(0);
    // Codes keep working with the same key.
    expect(
      (await app.client.kOtp.issue({ phoneNumber: PHONE })).error,
    ).toBeNull();
  });

  test("cannot be enabled for sign-in", () => {
    expect(() =>
      kotp({
        secretKey: LIVE_KEY,
        hashSecret: HASH_SECRET,
        mode: "signIn",
        text: true,
      }),
    ).toThrow(/text cannot be combined with mode: "signIn".*sign-up only/);
  });

  test("is absent unless enabled", async () => {
    const app = bootText({ text: false });
    await signUp(app.client, "off@example.com");
    expect(
      (await app.client.kOtp.text.issue({ phoneNumber: PHONE })).error?.status,
    ).toBe(404);
    expect((await app.client.kOtp.text.verify()).error?.status).toBe(404);
    expect(app.calls).toHaveLength(0);
    const options = { secretKey: LIVE_KEY, hashSecret: HASH_SECRET };
    expect(Object.keys(kotp(options).endpoints)).toEqual(["issue", "verify"]);
    expect(kotp({ ...options, text: true }).schema).toEqual(
      kotp(options).schema,
    );
  });

  test("shares the rate-limit rules", () => {
    const { rateLimit } = kotp({
      secretKey: LIVE_KEY,
      hashSecret: HASH_SECRET,
      text: true,
      rateLimit: { issue: { window: 30, max: 2 }, verify: false },
    });
    const ruleFor = (path: string) =>
      rateLimit?.find((rule) => rule.pathMatcher(path));
    expect(ruleFor("/k-otp/text/issue")).toMatchObject({ window: 30, max: 2 });
    expect(ruleFor("/k-otp/text/verify")).toBeUndefined();
  });
});

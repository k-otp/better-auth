import { DatabaseSync } from "node:sqlite";
import { kotp } from "@k-otp/better-auth";
import { betterAuth } from "better-auth";

export const db = new DatabaseSync("consumer.sqlite");
const issueId = "0192f3c4-8b7a-7c3e-9a51-2f4d6e8b1a90";
const plugin = kotp({
  secretKey: "sk_test_sqlite_fixture",
  hashSecret: "sqlite-fixture-hash-secret",
  uniquePhone: true,
  mode: "signIn",
  fetch: async (input) => {
    const path = new URL(input instanceof Request ? input.url : input).pathname;
    const expiresAt = new Date(Date.now() + 180000).toISOString();
    if (path === "/v1/issue") {
      return Response.json({
        issueId,
        expiresAt,
        attemptsRemaining: 5,
        queuedAt: new Date().toISOString(),
      });
    }
    if (path === "/v1/verify") {
      return Response.json({
        issueId,
        expiresAt,
        verified: true,
        verifiedAt: new Date().toISOString(),
        attemptsRemaining: 4,
      });
    }
    throw new Error("Unexpected OTP operation");
  },
});
export const auth = betterAuth({
  baseURL: "https://consumer.example",
  secret: "isolated-sqlite-integration-test-secret-for-better-auth",
  database: db,
  telemetry: { enabled: false },
  emailAndPassword: { enabled: true },
  plugins: process.env.KOTP_SCHEMA === "baseline" ? [] : [plugin],
});

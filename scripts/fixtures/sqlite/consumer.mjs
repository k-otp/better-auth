import assert from "node:assert/strict";
import { auth, db } from "./auth.mjs";

const baseURL = "https://consumer.example";
const cookies = new Map();
async function request(path, body) {
  const headers = new Headers({ origin: baseURL });
  headers.set(
    "cookie",
    [...cookies].map(([key, value]) => `${key}=${value}`).join("; "),
  );
  if (body) headers.set("content-type", "application/json");
  const response = await auth.handler(
    new Request(`${baseURL}/api/auth/${path}`, {
      method: body ? "POST" : "GET",
      headers,
      body: body && JSON.stringify(body),
    }),
  );
  assert.equal(response.status, 200, `Unexpected response for ${path}`);
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(";")[0];
    const index = pair.indexOf("=");
    cookies.set(pair.slice(0, index), pair.slice(index + 1));
  }
  return response.json();
}
if (process.env.KOTP_SCHEMA === "baseline") {
  await request("sign-up/email", {
    email: "existing@example.test",
    name: "Existing",
    password: "sqlite-fixture-password",
  });
} else {
  const existing = db
    .prepare("SELECT phoneNumberHash FROM user WHERE email = ?")
    .get("existing@example.test");
  assert.equal(existing.phoneNumberHash, null);
  const uniqueColumns = db
    .prepare(
      `SELECT info.name FROM pragma_index_list('user') AS idx JOIN pragma_index_info(idx.name) AS info WHERE idx."unique" = 1`,
    )
    .all()
    .map((column) => column.name);
  assert.ok(
    uniqueColumns.includes("phoneNumberHash"),
    "Missing unique phone hash index",
  );
  const issued = await request("k-otp/issue", { phoneNumber: "01000000000" });
  assert.ok(issued.issueId);
  assert.equal("code" in issued, false);
  assert.equal(
    (await request("k-otp/verify", { code: "123456" })).verified,
    true,
  );
  const { user } = await request("get-session");
  assert.match(user.phoneNumberHash, /^[0-9a-f]{64}$/);
  assert.ok(user.phoneVerifiedAt);
  const row = db
    .prepare("SELECT status, phoneSeal FROM kotpIssue WHERE issueId = ?")
    .get(issued.issueId);
  assert.equal(row.status, "consumed");
  assert.equal(row.phoneSeal, null);
  assert.equal(db.prepare("SELECT count(*) AS total FROM user").get().total, 2);
}
db.close();

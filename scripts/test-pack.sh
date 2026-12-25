#!/usr/bin/env bash
set -euo pipefail

root=$(pwd)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
tarball="$scratch/plugin.tgz"
bun pm pack --ignore-scripts --filename "$tarball" --quiet

if (( $# == 0 )); then
  set -- 1.7.0 "$(node -p "require('./package.json').devDependencies['better-auth']")"
fi

for version in "$@"; do
  echo "Testing installed plugin with Better Auth $version"
  consumer=$(mktemp -d "$scratch/consumer.XXXXXX")
  (
    cd "$consumer"
    node --input-type=module - "$version" "$tarball" <<'JS'
import { writeFileSync } from "node:fs";
const [version, tarball] = process.argv.slice(2);
writeFileSync("package.json", JSON.stringify({
  private: true,
  type: "module",
  dependencies: {
    "@k-otp/better-auth": `file:${tarball}`,
    "@better-auth/core": version,
    "better-auth": version,
  },
}));
JS
    bun install --ignore-scripts --linker=isolated
    cp "$root/test/plugin.test.ts" .
    bun test --timeout 10000 plugin.test.ts

    cp "$root/scripts/published-types.ts" consumer.mts
    cp "$root/scripts/published-types.ts" consumer.cts
    "$root/node_modules/.bin/tsc" --noEmit --strict --skipLibCheck \
      --target ES2022 --module NodeNext consumer.mts consumer.cts

    node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { kotp } from "@k-otp/better-auth";
import { kotpClient } from "@k-otp/better-auth/client";
const require = createRequire(import.meta.url);
const { version } = require("@k-otp/better-auth/package.json");
const options = { secretKey: "sk_test_fixture", hashSecret: "pack-test-hash-secret" };
for (const factory of [kotp, require("@k-otp/better-auth").kotp]) {
  assert.equal(factory(options).version, version);
}
assert.equal(kotpClient().id, "k-otp");
assert.equal(require("@k-otp/better-auth/client").kotpClient().id, "k-otp");
JS
  )
done

#!/usr/bin/env bash
set -euo pipefail

root=$PWD
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
tarball="$scratch/plugin.tgz"
bun pm pack --ignore-scripts --filename "$tarball" --quiet
version=$(node -p "require('./package.json').devDependencies['better-auth']")
cp scripts/fixtures/sqlite/*.mjs "$scratch/"
cd "$scratch"
printf '{"private":true,"type":"module","dependencies":{"@k-otp/better-auth":"file:./plugin.tgz","better-auth":"%s","@better-auth/core":"%s"}}\n' "$version" "$version" > package.json
bun install --ignore-scripts --linker=isolated
cli="$root/node_modules/.bin/auth"
export BETTER_AUTH_TELEMETRY=0
KOTP_SCHEMA=baseline "$cli" migrate --config ./auth.mjs --yes
KOTP_SCHEMA=baseline node consumer.mjs
"$cli" migrate --config ./auth.mjs --yes
"$cli" migrate --config ./auth.mjs --yes
node consumer.mjs

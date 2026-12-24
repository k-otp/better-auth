# Releasing

`@k-otp/better-auth` is published to npm with
[provenance](https://docs.npmjs.com/generating-provenance-statements).
[Sampo](https://github.com/bruits/sampo) owns the version and `CHANGELOG.md`.

## Adding a changeset

Every PR that changes what users get (`src/`, `package.json`) adds a changeset.
CI warns when one is missing.

```bash
sampo add
sampo add -p npm/@k-otp/better-auth -b patch -m "Fix ..."
```

The package id is always `npm/@k-otp/better-auth`. Write the text for users: it
becomes the changelog entry. `patch` for fixes, `minor` for compatible
features, `major` for breaking changes.

Preview:

```bash
SAMPO_RELEASE_BRANCH=main sampo release --dry-run
```

## Day-to-day flow

1. PRs add changesets.
2. After merge to `main`, `.github/workflows/release.yml` runs Sampo, which
   keeps a `sampo/release` PR up to date (version bump + changelog).
3. Merging that PR pushes the new version to `main`. If the version is not on
   npm yet, the workflow builds, tests and publishes it through npm Trusted
   Publishing (OIDC), which adds provenance.

The workflow skips the initial `0.0.0` placeholder and versions with pending
changesets.

## Trusted Publishing setup (once, by the owner)

npm can only trust a package that exists, so publish the first version by hand
(see below). Then connect this repository's workflow:

```bash
npm trust github @k-otp/better-auth --repo k-otp/better-auth --file release.yml --allow-publish
```

It needs npm >= 11.15 and an account with two-factor authentication. The package
settings on npmjs.com offer the same. A new connection expires unless a publish
succeeds within two days.

Then set the repository variable `NPM_TRUSTED_PUBLISHING` to `true` (GitHub →
Settings → Secrets and variables → Actions → Variables). Until then the workflow
only warns.

The workflow also needs:

- `id-token: write` (already in `release.yml`) and a GitHub-hosted runner. npm
  does not accept OIDC from self-hosted runners.
- Node 24, which supplies npm >= 11.5.1.
- Actions allowed to create and approve pull requests (the Sampo release PR).

There is no npm token in the repository or its secrets.

## Manual publish

Only for the first version, or when the workflow cannot publish. Provenance
needs the workflow's identity, so do not pass `--provenance` here.

```bash
npm login
bun install --frozen-lockfile
bun run check
bun run test:pack
npm publish "$(bun pm pack --quiet)" --access public
```

Publish the `bun pm pack` tarball, never `npm publish` of the working tree
without a build (`prepublishOnly` refuses a missing `dist/`). Then tag the
released version and create its GitHub Release.

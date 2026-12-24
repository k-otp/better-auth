import type { BetterAuthClientPlugin } from "@better-auth/core";

import { KOTP_ERROR_CODES } from "./errors.js";
import type { kotp } from "./plugin.js";
import type { KotpOptions } from "./types.js";

export type KotpClientOptions = {
  /**
   * Set to `true` when the server uses `text: true`. Adds the types of
   * `authClient.kOtp.text.issue` and `authClient.kOtp.text.verify`.
   */
  text?: boolean;
};

/**
 * Client plugin. Infers `authClient.kOtp.issue` and `authClient.kOtp.verify`
 * from the server paths `/k-otp/issue` and `/k-otp/verify`.
 *
 * Import this from `@k-otp/better-auth/client` in browser bundles. The root
 * entry loads the server plugin and `@k-otp/sdk/server`.
 *
 * `satisfies` (not a `BetterAuthClientPlugin` return annotation) keeps
 * `$InferServerPlugin` concrete. Annotating the return widens endpoints to
 * an index signature and drops inference for this plugin and its siblings.
 */
export const kotpClient = <O extends KotpClientOptions = KotpClientOptions>(
  _options?: O,
) => {
  return {
    id: "k-otp",
    $InferServerPlugin: {} as ReturnType<typeof kotp<KotpOptions & O>>,
    $ERROR_CODES: KOTP_ERROR_CODES,
    // The client sends GET when a call has no body, as `text.verify()` does.
    pathMethods: {
      "/k-otp/text/verify": "POST",
    },
    atomListeners: [
      {
        matcher: (path: string) =>
          path === "/k-otp/verify" || path === "/k-otp/text/verify",
        signal: "$sessionSignal",
      },
    ],
  } satisfies BetterAuthClientPlugin;
};

export type KotpClientPlugin = ReturnType<typeof kotpClient>;

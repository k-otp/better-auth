import type {} from "@better-auth/core";

import { kotpClient } from "./client.js";
import {
  KOTP_ERROR_CODES,
  type KotpError,
  type KotpErrorCode,
} from "./errors.js";
import {
  hashPhoneNumber,
  InvalidPhoneNumberError,
  normalizeKoreanE164,
  readEncryptedPhone,
} from "./phone.js";
import { kotp } from "./plugin.js";
import { KOTP_ISSUE_MODEL } from "./schema.js";
import type { KotpMode, KotpOptions, KotpRateRule } from "./types.js";

export {
  hashPhoneNumber,
  InvalidPhoneNumberError,
  KOTP_ERROR_CODES,
  KOTP_ISSUE_MODEL,
  type KotpError,
  type KotpErrorCode,
  type KotpMode,
  type KotpOptions,
  type KotpRateRule,
  kotp,
  kotpClient,
  normalizeKoreanE164,
  readEncryptedPhone,
};

declare module "@better-auth/core" {
  interface BetterAuthPluginRegistry<AuthOptions, Options> {
    "k-otp": {
      creator: typeof kotp;
    };
  }
}

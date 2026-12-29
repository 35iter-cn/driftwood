import { ApiError } from "./api-client";
import { t } from "./i18n";

export function describeApiError(err: unknown): string {
  if (!(err instanceof ApiError)) return t("submit.failed");
  switch (err.code) {
    case "invalid_url":
      return t("err.invalid_url");
    case "turnstile_failed":
      return t("err.turnstile_failed");
    case "rate_limited":
      return t("err.rate_limited");
    case "not_found":
      return t("err.not_found");
    default:
      return `${t("submit.failed")} (${err.code})`;
  }
}

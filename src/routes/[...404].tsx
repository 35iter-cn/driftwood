import { Title } from "@solidjs/meta";
import type { RouteDefinition } from "@solidjs/router";
import { httpStatus } from "@solidjs/web";
import { t } from "../web/lib/i18n";

export const route = {
  preload: () => httpStatus(404),
} satisfies RouteDefinition;

export default function NotFound() {
  return (
    <main class="mx-auto w-full max-w-4xl space-y-3 px-4 py-10">
      <Title>Not found — Driftwood</Title>
      <h1 class="text-xl font-semibold">{t("notfound.title")}</h1>
      <a href="/" class="link link-primary text-sm">
        ← {t("notfound.back")}
      </a>
    </main>
  );
}

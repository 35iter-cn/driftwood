import { Title } from "@solidjs/meta";
import { t } from "../web/lib/i18n";

export default function AboutPage() {
  return (
    <main class="mx-auto w-full max-w-[44rem] space-y-4 px-4 py-6">
      <Title>About — Driftwood</Title>
      <section class="prose prose-sm">
        <h2 class="font-semibold text-muted">{t("about.title")}</h2>
        <p class="max-w-[65ch] leading-relaxed">{t("about.body1")}</p>
        <p class="max-w-[65ch] leading-relaxed text-muted">{t("about.body2")}</p>
      </section>
    </main>
  );
}

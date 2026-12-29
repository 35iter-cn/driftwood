import { createSignal, onSettled } from "solid-js";
import { z } from "zod";
import { ApiError, submitLink } from "../lib/api-client";
import { t } from "../lib/i18n";
import { executeTurnstile } from "../lib/turnstile";

export default function SubmitCard(props: { onAccepted: (id: string) => void }) {
  const [url, setUrl] = createSignal("");
  const [notice, setNotice] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [sitekey, setSitekey] = createSignal<string | null>(null);

  onSettled(() => {
    fetch("/api/config")
      .then((res) => res.json())
      .then((body) => {
        const parsed = z.object({ turnstileSitekey: z.string() }).safeParse(body);
        if (parsed.success) setSitekey(parsed.data.turnstileSitekey || null);
      })
      .catch(() => undefined);
  });

  async function onSubmit(event: Event) {
    event.preventDefault();
    setBusy(true);
    setNotice(t("submit.submitting"));
    try {
      const token = await executeTurnstile(sitekey(), "submit");
      const result = await submitLink(url(), token);
      props.onAccepted(result.post.id);
      if ("already" in result && result.already) setNotice(t("submit.existing"));
      else setNotice(t("submit.accepted"));
      setUrl("");
    } catch (err) {
      setNotice(failureNotice(err));
    } finally {
      setBusy(false);
    }
  }

  function failureNotice(err: unknown): string {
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

  return (
    <section class="card border border-base-200 bg-base-100">
      <div class="card-body gap-3 p-4">
        <h2 class="text-sm font-semibold">{t("submit.title")}</h2>
        <form class="flex flex-col gap-2 sm:flex-row" onSubmit={onSubmit}>
          <input
            class="input input-bordered grow"
            placeholder={t("submit.placeholder")}
            value={url()}
            onInput={(e) => setUrl(e.currentTarget.value)}
          />
          <button class="btn btn-primary" type="submit" disabled={busy()}>
            {t("submit.button")}
          </button>
        </form>
        {notice() && <p class="text-xs opacity-70">{notice()}</p>}
      </div>
    </section>
  );
}

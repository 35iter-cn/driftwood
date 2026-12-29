import { createSignal, onSettled } from "solid-js";
import { z } from "zod";
import type { ReportReason } from "../../shared/api";
import { ApiError, reportPost } from "../lib/api-client";
import { executeTurnstile } from "../lib/turnstile";
import { t } from "../lib/i18n";

const REASONS: ReportReason[] = ["copyright", "inappropriate", "broken", "duplicate", "other"];

export default function ReportDialog(props: { postId: string; onClose: () => void }) {
  const [reason, setReason] = createSignal<ReportReason>("copyright");
  const [note, setNote] = createSignal("");
  const [done, setDone] = createSignal<string | null>(null);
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
    try {
      const token = await executeTurnstile(sitekey(), "report");
      await reportPost(props.postId, reason(), note() || null, token);
      setDone(t("report.done"));
    } catch (err) {
      setDone(err instanceof ApiError ? `${t("submit.failed")} (${err.code})` : t("submit.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="modal modal-open" role="dialog" aria-modal="true">
      <div class="modal-box max-w-sm mx-3 relative">
        <h3 class="font-bold text-sm pr-8">{t("report.title")}</h3>
        <p class="text-xs opacity-60 mt-1">{t("report.hint")}</p>
        <fieldset class="mt-3 space-y-0.5">
          <legend class="sr-only">Reason</legend>
          {REASONS.map((r) => (
            <label class="label justify-start gap-2 cursor-pointer py-1.5">
              <input
                type="radio"
                name="reason"
                class="radio radio-sm radio-primary"
                checked={reason() === r}
                onChange={() => setReason(r)}
              />
              <span class="label-text text-sm">{t(`report.reason.${r}`)}</span>
            </label>
          ))}
        </fieldset>
        <textarea
          class="textarea textarea-bordered w-full mt-2 text-sm"
          rows={3}
          placeholder={t("report.note")}
          value={note()}
          onInput={(e) => setNote(e.currentTarget.value)}
        />
        {done() && <p class="text-xs mt-2">{done()}</p>}
        <div class="modal-action">
          <button class="btn btn-ghost btn-sm" type="button" onClick={props.onClose}>
            {t("report.close")}
          </button>
          <button class="btn btn-primary btn-sm" type="button" disabled={busy()} onClick={onSubmit}>
            {t("report.submit")}
          </button>
        </div>
      </div>
    </div>
  );
}

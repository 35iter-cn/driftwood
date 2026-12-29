import { t } from "../lib/i18n";

export default function PlaceholderCard(props: { failed?: boolean }) {
  return (
    <article class="card border border-dashed border-base-300 bg-base-100 opacity-70">
      <div class="card-body gap-2 p-4">
        <span class="loading loading-spinner loading-xs" />
        <p class="text-sm">{props.failed ? t("card.archiveFailed") : t("card.archiving")}</p>
      </div>
    </article>
  );
}

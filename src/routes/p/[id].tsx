import { Title } from "@solidjs/meta";
import { useParams } from "@solidjs/router";
import { createSignal, onSettled, Show } from "solid-js";
import type { PostView } from "../../shared/api";
import PostCard from "../../web/components/PostCard";
import ReportDialog from "../../web/components/ReportDialog";
import Skeleton from "../../web/components/Skeleton";
import { fetchPost } from "../../web/lib/api-client";
import { t } from "../../web/lib/i18n";

export default function PostPage() {
  const params = useParams();
  const [post, setPost] = createSignal<PostView | null>(null);
  const [loadFailed, setLoadFailed] = createSignal(false);
  const [reporting, setReporting] = createSignal(false);

  onSettled(() => {
    const id = params.id ?? "";
    fetchPost(id)
      .then(setPost)
      .catch(() => setLoadFailed(true));
  });

  return (
    <main class="mx-auto w-full max-w-[44rem] space-y-3 px-4 py-6">
      <Title>Entry — Driftwood</Title>
      <a href="/" class="link link-primary text-sm">
        {t("detail.back")}
      </a>

      <Show when={!post() && !loadFailed()}>
        <Skeleton cards={1} media />
      </Show>

      <Show when={loadFailed()}>
        <p class="text-sm opacity-70">{t("card.archiveFailed")}</p>
      </Show>

      <Show when={post()?.status === "hidden"}>
        <div role="alert" class="alert alert-warning text-sm">
          <span>{t("hidden.banner")}</span>
        </div>
      </Show>

      <Show when={post()}>
        {(entry) => (
          <>
            <PostCard post={entry()} detail onReport={() => setReporting(true)} />
            <dl class="grid grid-cols-1 gap-y-1 text-xs opacity-50 sm:grid-cols-2">
              <div class="flex justify-between gap-2">
                <dt>{t("detail.archivedAt")}</dt>
                <dd>{new Date(entry().ingestedAt).toISOString()}</dd>
              </div>
              <div class="flex justify-between gap-2">
                <dt>{t("detail.entryId")}</dt>
                <dd class="font-mono">{entry().id}</dd>
              </div>
            </dl>
          </>
        )}
      </Show>

      <Show when={reporting() && post()}>
        <ReportDialog postId={params.id ?? ""} onClose={() => setReporting(false)} />
      </Show>
    </main>
  );
}

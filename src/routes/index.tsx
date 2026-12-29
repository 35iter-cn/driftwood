import { Title } from "@solidjs/meta";
import { createSignal, For, onSettled, Show } from "solid-js";
import type { PostView } from "../shared/api";
import PlaceholderCard from "../web/components/PlaceholderCard";
import PostCard from "../web/components/PostCard";
import ReportDialog from "../web/components/ReportDialog";
import Skeleton from "../web/components/Skeleton";
import SubmitCard from "../web/components/SubmitCard";
import { fetchFeed, fetchPost } from "../web/lib/api-client";
import { t } from "../web/lib/i18n";

const POLL_INTERVAL_MS = 3_000;
const POLL_DEADLINE_MS = 90_000;

export default function TimelinePage() {
  const [loading, setLoading] = createSignal(true);
  const [posts, setPosts] = createSignal<PostView[]>([]);
  const [pendingIds, setPendingIds] = createSignal<string[]>([]);
  const [failedIds, setFailedIds] = createSignal<string[]>([]);
  const [cursor, setCursor] = createSignal<string | null>(null);
  const [loadingMore, setLoadingMore] = createSignal(false);
  const [reportFor, setReportFor] = createSignal<string | null>(null);

  async function loadFeed(): Promise<void> {
    try {
      const page = await fetchFeed(20);
      setPosts(page.posts);
      setCursor(page.nextCursor ?? null);
    } catch {
      // feed stays empty; submit flow still works
    } finally {
      setLoading(false);
    }
  }

  async function loadMore(): Promise<void> {
    const next = cursor();
    if (!next || loadingMore()) return;
    setLoadingMore(true);
    try {
      const page = await fetchFeed(20, next);
      setPosts((prev) => [...prev, ...page.posts]);
      setCursor(page.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  }

  function stopTracking(id: string): void {
    setPendingIds((prev) => prev.filter((x) => x !== id));
  }

  function markFailed(id: string): void {
    stopTracking(id);
    setFailedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }

  function pollUntilSettled(id: string): void {
    const deadline = Date.now() + POLL_DEADLINE_MS;
    const timer = setInterval(async () => {
      if (Date.now() > deadline) {
        clearInterval(timer);
        markFailed(id);
        return;
      }
      try {
        const post = await fetchPost(id);
        if (post.status === "pending") return;
        clearInterval(timer);
        stopTracking(id);
        if (post.status === "failed") {
          markFailed(id);
        } else if (post.status === "ready") {
          setPosts((prev) => [post, ...prev.filter((p) => p.id !== id)]);
        }
      } catch {
        // transient poll failures are ignored until the deadline
      }
    }, POLL_INTERVAL_MS);
  }

  function trackSubmission(id: string): void {
    setPendingIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    pollUntilSettled(id);
  }

  onSettled(() => {
    void loadFeed();
  });

  return (
    <main class="mx-auto w-full max-w-[44rem] space-y-3 px-4 py-6">
      <Title>Timeline — Driftwood</Title>
      <SubmitCard onAccepted={trackSubmission} />

      <section class="space-y-3">
        <h2 class="font-display text-base font-semibold">{t("feed.heading")}</h2>
        <Show when={loading()}>
          <Skeleton cards={2} media />
        </Show>
        <For each={failedIds()}>{(_id) => <PlaceholderCard failed />}</For>
        <For each={pendingIds()}>{(_id) => <PlaceholderCard />}</For>
        <Show
          when={
            !loading() &&
            posts().length === 0 &&
            pendingIds().length === 0 &&
            failedIds().length === 0
          }
        >
          <p class="text-sm opacity-60">{t("feed.empty")}</p>
        </Show>
        <div class="divide-y divide-base-200">
          <For each={posts()}>
            {(post) => <PostCard post={post} onReport={(id) => setReportFor(id)} />}
          </For>
        </div>
        <Show when={cursor()}>
          <button
            class="btn btn-ghost btn-sm w-full"
            type="button"
            disabled={loadingMore()}
            onClick={() => void loadMore()}
          >
            {loadingMore() && <span class="loading loading-spinner loading-xs" />}
            {t("feed.loadMore")}
          </button>
        </Show>
      </section>

      <Show when={reportFor()}>
        {(id) => <ReportDialog postId={id()} onClose={() => setReportFor(null)} />}
      </Show>
    </main>
  );
}

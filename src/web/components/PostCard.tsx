import { For } from "solid-js";
import type { PostView } from "../../shared/api";
import { t, useLocale } from "../lib/i18n";
import LazyVideo from "./LazyVideo";

export default function PostCard(props: { post: PostView; onReport?: (id: string) => void }) {
  const [locale] = useLocale();
  const visibleMedia = () => props.post.media.filter((m) => m.kind !== "poster");
  const posterUrl = () => props.post.media.find((m) => m.kind === "poster")?.url;
  return (
    <article class="timeline-item">
      <div class="flex flex-col gap-3">
        <header class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-full bg-neutral text-neutral-content flex items-center justify-center font-semibold shrink-0">
            {(props.post.authorName ?? "?").slice(0, 1).toUpperCase()}
          </div>
          <div class="grow min-w-0">
            <div class="font-semibold leading-tight truncate">
              {props.post.authorName ?? "unknown"}
            </div>
            <div class="text-xs opacity-60">
              {props.post.authorHandle ? `@${props.post.authorHandle} · ` : ""}
              <span class="badge badge-outline badge-xs align-middle">{props.post.platform}</span>
            </div>
          </div>
          {props.post.publishedAt && (
            <time
              class="text-xs opacity-50"
              datetime={new Date(props.post.publishedAt).toISOString()}
              title={new Intl.DateTimeFormat(locale() === "zh" ? "zh-CN" : "en-US", {
                dateStyle: "long",
              }).format(new Date(props.post.publishedAt))}
            >
              {new Intl.DateTimeFormat(locale() === "zh" ? "zh-CN" : "en-US", {
                year: "2-digit",
                month: "numeric",
                day: "numeric",
              }).format(new Date(props.post.publishedAt))}
            </time>
          )}
        </header>

        {props.post.text && (
          <p class="text-[15px] leading-relaxed whitespace-pre-wrap">{props.post.text}</p>
        )}

        <For each={visibleMedia()}>
          {(m) =>
            m.kind === "video" ? (
              <figure class="relative rounded-xl overflow-hidden m-0">
                <LazyVideo
                  url={m.url}
                  poster={posterUrl()}
                  width={m.width ?? undefined}
                  height={m.height ?? undefined}
                />
                <figcaption class="absolute bottom-2 left-2 badge badge-neutral badge-sm">
                  {t("card.archivedVideo")}
                </figcaption>
              </figure>
            ) : (
              <figure class="relative rounded-xl overflow-hidden bg-base-200 m-0">
                <img src={m.url} loading="lazy" decoding="async" alt="" class="w-full" />
                <figcaption class="absolute bottom-2 left-2 badge badge-neutral badge-sm">
                  {t("card.archivedVideo")}
                </figcaption>
              </figure>
            )
          }
        </For>

        {props.post.videoDegraded && (
          <p class="text-xs opacity-70">⚠ {t("card.videoNotArchived")}</p>
        )}
        {props.post.mediaSkipped > 0 && (
          <p class="text-xs opacity-50">
            {t("card.mediaSkipped").replace("{n}", String(props.post.mediaSkipped))}
          </p>
        )}

        <footer class="flex items-center justify-between gap-2 pt-1">
          <a
            href={props.post.sourceUrl}
            target="_blank"
            rel="noreferrer"
            class="btn btn-outline btn-sm"
          >
            ↗ {t("card.original")}
          </a>
          <button
            class="btn btn-ghost btn-sm"
            type="button"
            onClick={() => props.onReport?.(props.post.id)}
          >
            ⚑ {t("card.report")}
          </button>
        </footer>
      </div>
    </article>
  );
}

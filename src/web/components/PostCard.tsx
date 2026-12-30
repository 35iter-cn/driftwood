import { Copy, ExternalLink, Flag, Link2 } from "@lucide/solid";
import { createSignal, Show } from "solid-js";
import type { PostView } from "../../shared/api";
import { t, useLocale } from "../lib/i18n";
import Lightbox from "./Lightbox";
import MediaCarousel from "./MediaCarousel";
import MenuButton from "./MenuButton";

export default function PostCard(props: { post: PostView; onReport?: (id: string) => void }) {
  const [locale] = useLocale();
  const [lightboxAt, setLightboxAt] = createSignal<number | null>(null);
  let singleDownX = 0;
  let singleDownY = 0;

  const images = () => props.post.media.filter((m) => m.kind === "image");
  const hasMedia = () => props.post.media.some((m) => m.kind !== "poster");
  const singleImageOnly = () =>
    images().length === 1 && !props.post.media.some((m) => m.kind === "video");

  const dateLabel = (): string =>
    new Intl.DateTimeFormat(locale() === "zh" ? "zh-CN" : "en-US", {
      year: "2-digit",
      month: "numeric",
      day: "numeric",
    }).format(new Date(props.post.publishedAt as number));

  const menuItems = () => [
    {
      key: "original",
      label: t("card.original"),
      icon: ExternalLink,
      run: () => {
        window.open(props.post.sourceUrl, "_blank", "noopener");
      },
    },
    {
      key: "detail",
      label: t("menu.copyDetail"),
      icon: Link2,
      feedback: true,
      run: () => navigator.clipboard.writeText(`${location.origin}/p/${props.post.id}`),
    },
    {
      key: "copyOriginal",
      label: t("menu.copyOriginal"),
      icon: Copy,
      feedback: true,
      run: () => navigator.clipboard.writeText(props.post.sourceUrl),
    },
    {
      key: "report",
      label: t("card.report"),
      icon: Flag,
      run: () => props.onReport?.(props.post.id),
    },
  ];

  return (
    <article class="timeline-item">
      <div class="flex flex-col gap-3">
        <div class="flex items-center gap-2">
          <a
            href={`/p/${props.post.id}`}
            class="flex grow items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral font-semibold text-neutral-content">
              {(props.post.authorName ?? "?").slice(0, 1).toUpperCase()}
            </span>
            <span class="grow min-w-0">
              <span class="block font-semibold leading-tight truncate">
                {props.post.authorName ?? "unknown"}
              </span>
              <span class="block text-sm text-muted">
                {props.post.authorHandle ? `@${props.post.authorHandle} · ` : ""}
                {!hasMedia() && props.post.publishedAt ? (
                  <time
                    datetime={new Date(props.post.publishedAt).toISOString()}
                    title={new Intl.DateTimeFormat(locale() === "zh" ? "zh-CN" : "en-US", {
                      dateStyle: "long",
                    }).format(new Date(props.post.publishedAt))}
                  >
                    {dateLabel()}
                  </time>
                ) : null}
              </span>
            </span>
          </a>
          <span class="badge badge-outline align-middle text-xs">{props.post.platform}</span>
          <MenuButton items={menuItems()} />
        </div>

        {props.post.text && (
          <p class="text-base leading-relaxed whitespace-pre-wrap">{props.post.text}</p>
        )}

        <Show when={hasMedia()}>
          <div class="relative">
            <Show
              when={singleImageOnly() ? images()[0] : undefined}
              fallback={<MediaCarousel media={props.post.media} onOpen={(i) => setLightboxAt(i)} />}
            >
              {(m) => (
                <button
                  type="button"
                  aria-label={t("card.preview")}
                  class="block max-w-full cursor-pointer border-0 bg-transparent p-0 text-left"
                  onClick={(e) => {
                    if (e.detail === 0) setLightboxAt(0);
                  }}
                  onPointerDown={(e) => {
                    singleDownX = e.clientX;
                    singleDownY = e.clientY;
                  }}
                  onPointerUp={(e) => {
                    const dx = Math.abs(e.clientX - singleDownX);
                    const dy = Math.abs(e.clientY - singleDownY);
                    if (dx <= 8 && dy <= 8) setLightboxAt(0);
                  }}
                >
                  <img
                    src={m().url}
                    loading="lazy"
                    decoding="async"
                    alt=""
                    draggable={false}
                    class="block h-auto max-h-[min(62vh,480px)] w-auto max-w-full rounded-lg select-none"
                  />
                </button>
              )}
            </Show>
          </div>
          <Show when={props.post.publishedAt}>
            <div class="flex">
              <span class="rounded-full bg-black/55 px-2 py-0.5 text-xs text-white tabular-nums">
                {dateLabel()}
              </span>
            </div>
          </Show>
        </Show>

        {props.post.videoDegraded && (
          <p class="text-sm text-muted">⚠ {t("card.videoNotArchived")}</p>
        )}
        {props.post.mediaSkipped > 0 && (
          <p class="text-sm text-muted">
            {t("card.mediaSkipped").replace("{n}", String(props.post.mediaSkipped))}
          </p>
        )}
      </div>

      {lightboxAt() !== null && (
        <Lightbox
          media={props.post.media}
          start={lightboxAt() ?? 0}
          onClose={() => setLightboxAt(null)}
        />
      )}
    </article>
  );
}

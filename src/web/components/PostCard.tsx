import { Bird, Copy, ExternalLink, Flag, Globe, Link2, Video } from "@lucide/solid";
import { createSignal, Show } from "solid-js";
import type { PostView } from "../../shared/api";
import { t, useLocale } from "../lib/i18n";
import Lightbox from "./Lightbox";
import MediaCarousel from "./MediaCarousel";
import MenuButton from "./MenuButton";

const PLATFORM_MARK = {
  twitter: Bird,
  youtube: Video,
  generic: Globe,
} as const;

function PlatformMark(props: { platform: string }) {
  const Icon = PLATFORM_MARK[props.platform as keyof typeof PLATFORM_MARK] ?? Globe;
  return (
    <span
      role="img"
      title={props.platform}
      aria-label={props.platform}
      class="inline-flex text-muted"
    >
      <Icon size={17} />
    </span>
  );
}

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
      <div class="flex flex-col gap-4">
        <div class="flex items-center gap-2">
          <a
            href={`/p/${props.post.id}`}
            class="flex grow items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-neutral font-semibold text-neutral-content">
              {(props.post.authorName ?? "?").slice(0, 1).toUpperCase()}
            </span>
            <span class="grow min-w-0">
              <span class="block font-semibold leading-tight truncate">
                {props.post.authorName ?? "unknown"}
              </span>
              <span class="block text-muted">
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
          <PlatformMark platform={props.post.platform} />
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
            <div class="text-muted tabular-nums">{dateLabel()}</div>
          </Show>
        </Show>

        {props.post.videoDegraded && <p class="text-muted">⚠ {t("card.videoNotArchived")}</p>}
        {props.post.mediaSkipped > 0 && (
          <p class="text-muted">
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

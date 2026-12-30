import { createSignal, For, Show } from "solid-js";
import type { PostView } from "../../shared/api";
import { t, useLocale } from "../lib/i18n";
import HapticWrap from "./HapticWrap";
import LazyVideo from "./LazyVideo";
import Lightbox from "./Lightbox";
import MediaCarousel from "./MediaCarousel";
import MenuButton from "./MenuButton";

export default function PostCard(props: {
  post: PostView;
  onReport?: (id: string) => void;
  detail?: boolean;
}) {
  const [locale] = useLocale();
  const [lightboxAt, setLightboxAt] = createSignal<number | null>(null);
  let singleDownX = 0;
  let singleDownY = 0;
  const images = () => props.post.media.filter((m) => m.kind === "image");
  const videos = () => props.post.media.filter((m) => m.kind === "video");
  const posters = () => props.post.media.filter((m) => m.kind === "poster");

  const dateLabel = (): string =>
    new Intl.DateTimeFormat(locale() === "zh" ? "zh-CN" : "en-US", {
      year: "2-digit",
      month: "numeric",
      day: "numeric",
    }).format(new Date(props.post.publishedAt as number));

  return (
    <article class="timeline-item">
      <div class="flex flex-col gap-3">
        <a
          href={`/p/${props.post.id}`}
          class="flex items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-accent"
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
              <span class="badge badge-outline align-middle">{props.post.platform}</span>
            </span>
          </span>
          {props.post.publishedAt && (
            <time
              class="text-sm text-muted"
              datetime={new Date(props.post.publishedAt).toISOString()}
              title={new Intl.DateTimeFormat(locale() === "zh" ? "zh-CN" : "en-US", {
                dateStyle: "long",
              }).format(new Date(props.post.publishedAt))}
            >
              {dateLabel()}
            </time>
          )}
        </a>

        {props.post.text && (
          <p class="text-base leading-relaxed whitespace-pre-wrap">{props.post.text}</p>
        )}

        {props.detail ? (
          <>
            <For each={images()}>
              {(m) => (
                <img
                  src={m.url}
                  loading="lazy"
                  decoding="async"
                  alt=""
                  class="w-full rounded-2xl"
                />
              )}
            </For>
            <For each={videos()}>
              {(v, i) => (
                <LazyVideo
                  url={v.url}
                  poster={posters()[i()]?.url}
                  width={v.width ?? undefined}
                  height={v.height ?? undefined}
                  detail
                />
              )}
            </For>
          </>
        ) : (
          <>
            <Show when={images().length === 1 ? images()[0] : undefined}>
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
                    class="block h-auto max-h-[min(62vh,480px)] w-auto max-w-full rounded-2xl select-none"
                  />
                </button>
              )}
            </Show>
            <Show when={images().length > 1}>
              <MediaCarousel images={images()} onOpen={(i) => setLightboxAt(i)} />
            </Show>
            <For each={videos()}>
              {(v, i) => (
                <figure class="relative m-0 overflow-hidden rounded-2xl">
                  <HapticWrap>
                    <LazyVideo
                      url={v.url}
                      poster={posters()[i()]?.url}
                      width={v.width ?? undefined}
                      height={v.height ?? undefined}
                    />
                  </HapticWrap>
                </figure>
              )}
            </For>
          </>
        )}

        {props.post.videoDegraded && (
          <p class="text-sm text-muted">⚠ {t("card.videoNotArchived")}</p>
        )}
        {props.post.mediaSkipped > 0 && (
          <p class="text-sm text-muted">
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
          <div class="flex items-center gap-1">
            <MenuButton
              items={[
                {
                  key: "detail",
                  label: t("menu.copyDetail"),
                  feedback: true,
                  run: () => navigator.clipboard.writeText(`${location.origin}/p/${props.post.id}`),
                },
                {
                  key: "original",
                  label: t("menu.copyOriginal"),
                  feedback: true,
                  run: () => navigator.clipboard.writeText(props.post.sourceUrl),
                },
                {
                  key: "report",
                  label: t("card.report"),
                  run: () => props.onReport?.(props.post.id),
                },
              ]}
            />
          </div>
        </footer>
      </div>

      {lightboxAt() !== null && (
        <Lightbox images={images()} start={lightboxAt() ?? 0} onClose={() => setLightboxAt(null)} />
      )}
    </article>
  );
}

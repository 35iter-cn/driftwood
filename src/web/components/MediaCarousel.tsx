import { createMemo, createSignal, For, Show } from "solid-js";
import type { MediaView } from "../../shared/api";
import { t } from "../lib/i18n";
import { isVideoKind, postersOf, slidesOf } from "../lib/media";
import CarouselArrow from "./CarouselArrow";
import HapticWrap from "./HapticWrap";
import VideoPlayer from "./VideoPlayer";

export default function MediaCarousel(props: {
  media: MediaView[];
  onOpen: (index: number) => void;
}) {
  const [index, setIndex] = createSignal(0);
  let track: HTMLFieldSetElement | undefined;
  let downX = 0;
  let downY = 0;

  const slides = createMemo(() => {
    let videos = 0;
    return slidesOf(props.media).map((media, i) => ({
      media,
      index: i,
      videoOrdinal: isVideoKind(media.kind) ? videos++ : -1,
    }));
  });

  const posters = createMemo(() => postersOf(props.media));

  const FALLBACK_ASPECT: Record<string, number> = {
    video: 16 / 9,
    hls: 16 / 9,
    image: 4 / 3,
  };

  const aspectOf = (m: MediaView): number =>
    m.width && m.height ? m.width / m.height : (FALLBACK_ASPECT[m.kind] ?? 4 / 3);

  const maxAspect = createMemo(() => {
    let m = 0;
    for (const s of slides()) m = Math.max(m, aspectOf(s.media));
    return m || 4 / 3;
  });

  function buttons(): HTMLButtonElement[] {
    return track ? [...track.querySelectorAll("button")] : [];
  }

  function stepTo(next: number): void {
    if (!track) return;
    const list = buttons();
    const clamped = Math.max(0, Math.min(list.length - 1, next));
    if (!list[clamped]) return;
    track.scrollTo({ left: list[clamped].offsetLeft, behavior: "smooth" });
  }

  function onScroll(): void {
    if (!track) return;
    const left = track.scrollLeft;
    let best = 0;
    let bestDist = Infinity;
    buttons().forEach((b, i) => {
      const d = Math.abs(b.offsetLeft - left);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    if (best !== index()) setIndex(best);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === "ArrowRight") stepTo(index() + 1);
    else if (event.key === "ArrowLeft") stepTo(index() - 1);
    else if (event.key === "Enter" || event.key === " ") props.onOpen(index());
  }

  function fixAspect(event: Event): void {
    const img = event.currentTarget as HTMLImageElement;
    if (!img.naturalWidth || !img.naturalHeight) return;
    const button = img.parentElement;
    if (button instanceof HTMLElement)
      button.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
  }

  return (
    <div class="@container group relative" style={{ "--dw-max-aspect": String(maxAspect()) }}>
      <fieldset
        ref={(el) => (track = el)}
        class={`no-scrollbar relative -mx-4 flex w-auto min-w-0 px-4 scroll-p-4 lg:mx-0 lg:w-full lg:px-0 lg:scroll-p-0 ${"h-[clamp(160px,calc(100cqw/var(--dw-max-aspect)),560px)]"} snap-x snap-mandatory gap-2 overflow-x-auto`}
        onScroll={onScroll}
        onKeyDown={onKey}
      >
        <For each={slides()}>
          {(s) => (
            <HapticWrap>
              <button
                type="button"
                aria-label={`${s.index + 1} / ${slides().length}`}
                class="relative block h-full shrink-0 cursor-pointer overflow-hidden rounded-lg border-0 bg-transparent p-0 snap-start"
                style={{
                  "aspect-ratio":
                    s.media.width && s.media.height
                      ? `${s.media.width} / ${s.media.height}`
                      : `${FALLBACK_ASPECT[s.media.kind] ?? 4 / 3}`,
                }}
                onClick={(e) => {
                  if (e.detail === 0) props.onOpen(s.index);
                }}
                onPointerDown={(e) => {
                  downX = e.clientX;
                  downY = e.clientY;
                }}
                onPointerUp={(e) => {
                  const dx = Math.abs(e.clientX - downX);
                  const dy = Math.abs(e.clientY - downY);
                  if (dx <= 8 && dy <= 8) props.onOpen(s.index);
                }}
              >
                <Show
                  when={isVideoKind(s.media.kind)}
                  fallback={
                    <img
                      src={s.media.url}
                      loading={s.index === 0 ? undefined : "lazy"}
                      decoding="async"
                      alt=""
                      draggable={false}
                      class="pointer-events-none block h-full w-full select-none object-cover"
                      onLoad={fixAspect}
                    />
                  }
                >
                  <VideoPlayer
                    url={s.media.url}
                    poster={posters()[s.videoOrdinal]?.url}
                    width={s.media.width ?? undefined}
                    height={s.media.height ?? undefined}
                    contentType={s.media.contentType}
                    mode="inline"
                  />
                </Show>
              </button>
            </HapticWrap>
          )}
        </For>
      </fieldset>

      <Show when={slides().length > 1}>
        <CarouselArrow
          dir={-1}
          disabled={index() === 0}
          label={t("carousel.previous")}
          onActivate={() => stepTo(index() - 1)}
        />
        <CarouselArrow
          dir={1}
          disabled={index() === slides().length - 1}
          label={t("carousel.next")}
          onActivate={() => stepTo(index() + 1)}
        />
      </Show>
    </div>
  );
}

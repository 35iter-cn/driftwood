import { createSignal, For, Show } from "solid-js";
import type { MediaView } from "../../shared/api";
import { t } from "../lib/i18n";
import CarouselArrow from "./CarouselArrow";
import HapticWrap from "./HapticWrap";

export default function MediaCarousel(props: {
  images: MediaView[];
  onOpen: (index: number) => void;
}) {
  const [index, setIndex] = createSignal(0);
  let track: HTMLFieldSetElement | undefined;
  let downX = 0;
  let downY = 0;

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
    <div class="relative">
      <fieldset
        ref={(el) => (track = el)}
        class="no-scrollbar relative left-1/2 ml-[-50vw] flex w-screen min-w-0 lg:left-0 lg:ml-0 lg:w-full h-[clamp(240px,calc((min(100vw,44rem)-2rem)*0.6),400px)] snap-x snap-mandatory gap-2 overflow-x-auto"
        onScroll={onScroll}
        onKeyDown={onKey}
      >
        <For each={props.images}>
          {(m, i) => (
            <HapticWrap>
              <button
                type="button"
                aria-label={`${i() + 1} / ${props.images.length}`}
                class="block h-full shrink-0 cursor-pointer overflow-hidden rounded-lg border-0 bg-transparent p-0 snap-start"
                style={{
                  "aspect-ratio": m.width && m.height ? `${m.width} / ${m.height}` : undefined,
                }}
                onClick={(e) => {
                  if (e.detail === 0) props.onOpen(i());
                }}
                onPointerDown={(e) => {
                  downX = e.clientX;
                  downY = e.clientY;
                }}
                onPointerUp={(e) => {
                  const dx = Math.abs(e.clientX - downX);
                  const dy = Math.abs(e.clientY - downY);
                  if (dx <= 8 && dy <= 8) props.onOpen(i());
                }}
              >
                <img
                  src={m.url}
                  loading={i() === 0 ? undefined : "lazy"}
                  decoding="async"
                  alt=""
                  draggable={false}
                  class="pointer-events-none block h-full w-full select-none object-cover"
                  onLoad={fixAspect}
                />
              </button>
            </HapticWrap>
          )}
        </For>
      </fieldset>

      <Show when={props.images.length > 1}>
        <CarouselArrow
          dir={-1}
          disabled={index() === 0}
          label={t("carousel.previous")}
          onActivate={() => stepTo(index() - 1)}
        />
        <CarouselArrow
          dir={1}
          disabled={index() === props.images.length - 1}
          label={t("carousel.next")}
          onActivate={() => stepTo(index() + 1)}
        />
      </Show>
    </div>
  );
}

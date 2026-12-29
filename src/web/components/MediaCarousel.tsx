import { createSignal, For, Show } from "solid-js";
import type { MediaView } from "../../shared/api";
import { t } from "../lib/i18n";
import HapticWrap from "./HapticWrap";

export default function MediaCarousel(props: {
  images: MediaView[];
  onOpen: (index: number) => void;
}) {
  const [index, setIndex] = createSignal(0);
  let track: HTMLFieldSetElement | undefined;
  let downX = 0;
  let downY = 0;

  function step(next: number): void {
    if (!track) return;
    const clamped = Math.max(0, Math.min(props.images.length - 1, next));
    track.scrollTo({ left: clamped * track.clientWidth, behavior: "smooth" });
  }

  function onScroll(): void {
    if (!track) return;
    const next = Math.round(track.scrollLeft / track.clientWidth);
    if (next !== index()) setIndex(next);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === "ArrowRight") step(index() + 1);
    else if (event.key === "ArrowLeft") step(index() - 1);
    else if (event.key === "Enter" || event.key === " ") props.onOpen(index());
  }

  return (
    <div class="group relative">
      <fieldset
        ref={(el) => (track = el)}
        class="no-scrollbar flex w-full snap-x snap-mandatory overflow-x-auto rounded-xl"
        onScroll={onScroll}
        onKeyDown={onKey}
      >
        <For each={props.images}>
          {(m, i) => (
            <HapticWrap>
              <button
                type="button"
                aria-label={`${i() + 1} / ${props.images.length}`}
                class="block w-full shrink-0 snap-center cursor-pointer border-0 bg-transparent p-0"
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
                  class="tap-scale pointer-events-none block h-auto w-full select-none"
                />
              </button>
            </HapticWrap>
          )}
        </For>
      </fieldset>

      <button
        type="button"
        aria-label={t("carousel.previous")}
        class="absolute top-1/2 left-2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 md:flex"
        onClick={() => step(index() - 1)}
      >
        ‹
      </button>
      <button
        type="button"
        aria-label={t("carousel.next")}
        class="absolute top-1/2 right-2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 md:flex"
        onClick={() => step(index() + 1)}
      >
        ›
      </button>

      <Show when={props.images.length > 1}>
        <div class="mt-2 flex justify-center gap-1.5">
          <For each={props.images}>
            {(_, i) => (
              <button
                type="button"
                class="flex h-6 w-6 items-center justify-center"
                aria-label={`${i() + 1} / ${props.images.length}`}
                aria-current={i() === index() ? "true" : undefined}
                onClick={() => step(i())}
              >
                <span
                  class={`h-1.5 w-1.5 rounded-full ${i() === index() ? "bg-accent" : "bg-base-300"}`}
                />
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

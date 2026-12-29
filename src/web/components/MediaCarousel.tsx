import { createSignal, For, onCleanup, Show } from "solid-js";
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
  let activePointer = -1;
  let lastX = 0;
  let lastT = 0;
  let velocity = 0;
  let glideFrame = 0;

  function stride(): number {
    const buttons = track ? [...track.querySelectorAll("button")] : [];
    if (buttons.length > 1) return buttons[1].offsetLeft - buttons[0].offsetLeft;
    return track?.clientWidth ?? 1;
  }

  function settle(): void {
    if (!track) return;
    const step = stride();
    const target = Math.round(track.scrollLeft / step) * step;
    velocity = 0;
    if (Math.abs(target - track.scrollLeft) > 2) {
      track.scrollTo({ left: target, behavior: "smooth" });
    }
  }

  function glide(): void {
    cancelAnimationFrame(glideFrame);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || Math.abs(velocity) < 24) {
      settle();
      return;
    }
    const dt = 1 / 60;
    const step = (): void => {
      if (!track) return;
      const maxScroll = track.scrollWidth - track.clientWidth;
      const next = track.scrollLeft + velocity * dt;
      velocity *= Math.exp(-3.2 * dt);
      if (next <= 0 || next >= maxScroll || Math.abs(velocity) < 24) {
        track.scrollLeft = Math.max(0, Math.min(maxScroll, next));
        settle();
        return;
      }
      track.scrollLeft = next;
      glideFrame = requestAnimationFrame(step);
    };
    glideFrame = requestAnimationFrame(step);
  }

  function stopGlide(): void {
    cancelAnimationFrame(glideFrame);
    velocity = 0;
  }

  function onScroll(): void {
    if (!track) return;
    const next = Math.round(track.scrollLeft / stride());
    if (next !== index()) setIndex(next);
  }

  function stepTo(next: number): void {
    if (!track) return;
    const clamped = Math.max(0, Math.min(props.images.length - 1, next));
    track.scrollTo({ left: clamped * stride(), behavior: "smooth" });
  }

  onCleanup(() => stopGlide());

  function onKey(event: KeyboardEvent): void {
    if (event.key === "ArrowRight") stepTo(index() + 1);
    else if (event.key === "ArrowLeft") stepTo(index() - 1);
    else if (event.key === "Enter" || event.key === " ") props.onOpen(index());
  }

  return (
    <div class="group relative">
      <fieldset
        ref={(el) => (track = el as HTMLFieldSetElement | undefined)}
        class="no-scrollbar relative left-1/2 ml-[-50vw] flex w-screen min-w-0 gap-2 overflow-x-auto px-[calc(50vw-50vw)] lg:px-[19vw] xl:px-[26vw] [touch-action:pan-y]"
        onScroll={onScroll}
        onKeyDown={onKey}
      >
        <For each={props.images}>
          {(m, i) => (
            <HapticWrap>
              <button
                type="button"
                aria-label={`${i() + 1} / ${props.images.length}`}
                class="block w-screen shrink-0 snap-center cursor-pointer border-0 bg-transparent p-0 lg:w-[62vw] xl:w-[48vw]"
                onClick={(e) => {
                  if (e.detail === 0) props.onOpen(i());
                }}
                onPointerDown={(e) => {
                  downX = e.clientX;
                  downY = e.clientY;
                  activePointer = e.pointerId;
                  lastX = e.clientX;
                  lastT = performance.now();
                  velocity = 0;
                  stopGlide();
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (e.pointerId !== activePointer || !track) return;
                  const now = performance.now();
                  const dx = e.clientX - lastX;
                  const dt = Math.max(1, now - lastT) / 1000;
                  track.scrollLeft -= dx;
                  velocity = (-dx / dt) * 0.6 + velocity * 0.4;
                  lastX = e.clientX;
                  lastT = now;
                }}
                onPointerUp={(e) => {
                  if (e.pointerId !== activePointer) return;
                  activePointer = -1;
                  const dx = Math.abs(e.clientX - downX);
                  const dy = Math.abs(e.clientY - downY);
                  if (dx <= 8 && dy <= 8) {
                    velocity = 0;
                    props.onOpen(i());
                    return;
                  }
                  glide();
                }}
                onPointerCancel={(e) => {
                  if (e.pointerId === activePointer) activePointer = -1;
                  stopGlide();
                }}
              >
                <img
                  src={m.url}
                  loading={i() === 0 ? undefined : "lazy"}
                  decoding="async"
                  alt=""
                  draggable={false}
                  class="pointer-events-none block h-auto w-full select-none"
                />
              </button>
            </HapticWrap>
          )}
        </For>
      </fieldset>

      <Show when={props.images.length > 1}>
        <button
          type="button"
          aria-label={t("carousel.previous")}
          class="absolute top-1/2 left-2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 md:flex"
          onClick={() => stepTo(index() - 1)}
        >
          ‹
        </button>
        <button
          type="button"
          aria-label={t("carousel.next")}
          class="absolute top-1/2 right-2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 md:flex"
          onClick={() => stepTo(index() + 1)}
        >
          ›
        </button>
      </Show>
    </div>
  );
}

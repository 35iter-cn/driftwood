import { X } from "@lucide/solid";
import { createEffect, createMemo, createSignal, onCleanup, onSettled, Show } from "solid-js";
import type { MediaView } from "../../shared/api";
import { hapticTick } from "../lib/haptics";
import { t } from "../lib/i18n";
import { isVideoKind, postersOf, slidesOf } from "../lib/media";
import CarouselArrow from "./CarouselArrow";
import VideoPlayer from "./VideoPlayer";

const SCALE_MIN = 1;
const SCALE_MAX = 4;
const COMMIT_PX = 48;
const COMMIT_VELOCITY = 420;

export default function Lightbox(props: {
  media: MediaView[];
  start: number;
  onClose: () => void;
}) {
  const [index, setIndex] = createSignal(props.start);
  const [scale, setScale] = createSignal(SCALE_MIN);
  const [pan, setPan] = createSignal({ x: 0, y: 0 });
  const [drag, setDrag] = createSignal(0);
  const [exit, setExit] = createSignal<{ idx: number; dir: number } | null>(null);
  const [enterFrom, setEnterFrom] = createSignal<number>(0);
  let stage: HTMLDivElement | undefined;
  let wrap: HTMLDivElement | undefined;
  let shown: HTMLImageElement | undefined;
  let opener: HTMLElement | null = null;
  const pointers = new Map<number, { x: number; y: number }>();
  let single: { x: number; y: number; panX: number; panY: number; scale: number } | null = null;
  let pinch: { distance: number; scale: number } | null = null;
  let lastT = 0;
  let velocity = 0;

  const slides = createMemo(() => slidesOf(props.media));
  const posters = createMemo(() => postersOf(props.media));

  function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  function resetZoom(): void {
    setScale(SCALE_MIN);
    setPan({ x: 0, y: 0 });
  }

  function commit(dir: number): void {
    const target = index() + dir;
    if (target < 0 || target > slides().length - 1) {
      springBack();
      return;
    }
    hapticTick();
    setExit({ idx: index(), dir });
    setEnterFrom(dir);
    resetZoom();
    setDrag(0);
    setIndex(target);
    setTimeout(() => setExit(null), 520);
  }

  function springBack(): void {
    const node = stage?.firstElementChild as HTMLElement | undefined;
    node?.classList.add("lb-slide");
    setDrag(0);
    setTimeout(() => node?.classList.remove("lb-slide"), 260);
  }

  function switchTo(next: number): void {
    const delta = clamp(next, 0, slides().length - 1) - index();
    if (delta === 0) return;
    commit(Math.sign(delta));
  }

  function clampPan(next: { x: number; y: number }): { x: number; y: number } {
    const width = shown?.offsetWidth ?? 0;
    const height = shown?.offsetHeight ?? 0;
    const maxX = Math.max(0, (width * scale() - (stage?.clientWidth ?? 0)) / 2) + 24;
    const maxY = Math.max(0, (height * scale() - (stage?.clientHeight ?? 0)) / 2) + 24;
    return { x: clamp(next.x, -maxX, maxX), y: clamp(next.y, -maxY, maxY) };
  }

  onSettled(() => {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = document.documentElement;
    const prevOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    stage?.focus();
    preloadNeighbors(index());
    return () => {
      root.style.overflow = prevOverflow;
    };
  });

  createEffect(
    () => index(),
    (at) => preloadNeighbors(at),
  );

  function preloadNeighbors(at: number): void {
    for (const offset of [-1, 1]) {
      const neighbor = slides()[at + offset];
      if (neighbor && neighbor.kind === "image") new Image().src = neighbor.url;
    }
  }

  onCleanup(() => {
    window.removeEventListener("keydown", onKey);
    opener?.focus();
  });

  function onKey(event: KeyboardEvent): void {
    if (event.key === "Escape") props.onClose();
    else if (event.key === "ArrowRight") switchTo(index() + 1);
    else if (event.key === "ArrowLeft") switchTo(index() - 1);
  }

  function distance(): number {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function rubber(dx: number): number {
    const atEdge = (index() === 0 && dx > 0) || (index() === slides().length - 1 && dx < 0);
    return atEdge ? dx * 0.35 : dx;
  }

  function onPointerDown(event: PointerEvent): void {
    if (exit()) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    lastT = performance.now();
    velocity = 0;
    if (pointers.size === 2) {
      pinch = { distance: distance(), scale: scale() };
      single = null;
    } else if (pointers.size === 1) {
      single = {
        x: event.clientX,
        y: event.clientY,
        panX: pan().x,
        panY: pan().y,
        scale: scale(),
      };
      pinch = null;
    }
  }

  function onPointerMove(event: PointerEvent): void {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = performance.now();
    const dt = Math.max(1, now - lastT) / 1000;
    if (single && pointers.size === 1) {
      const dx = event.clientX - single.x;
      velocity = (-dx / dt) * 0.5 + velocity * 0.5;
      lastT = now;
      if (single.scale > 1) {
        setPan(clampPan({ x: single.panX + dx, y: single.panY + (event.clientY - single.y) }));
        return;
      }
      const node = stage?.firstElementChild as HTMLElement | undefined;
      node?.classList.remove("lb-slide");
      setDrag(rubber(dx));
      return;
    }
    if (pinch && pointers.size === 2) {
      setScale(clamp((pinch.scale * distance()) / pinch.distance, SCALE_MIN, SCALE_MAX));
    }
  }

  function onPointerUp(event: PointerEvent): void {
    const had = pointers.delete(event.pointerId);
    const start = single;
    single = null;
    pinch = null;
    if (!had || !start || pointers.size > 0) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) <= 8 && Math.abs(dy) <= 8) {
      if (scale() === 1 && (event.target === stage || event.target === wrap)) props.onClose();
      setDrag(0);
      return;
    }
    if (start.scale === 1 && (Math.abs(dx) >= COMMIT_PX || Math.abs(velocity) >= COMMIT_VELOCITY)) {
      if (Math.abs(dx) > Math.abs(dy)) commit(Math.sign(dx) === -1 ? 1 : -1);
      else springBack();
      return;
    }
    springBack();
  }

  const current = () => slides()[index()];

  function renderSlide(m: MediaView, videoOrdinal: number, extraClass: string, withZoom: boolean) {
    if (isVideoKind(m.kind)) {
      return (
        <div
          class={`relative h-full max-w-full ${extraClass}`}
          style={{ "aspect-ratio": m.width && m.height ? `${m.width} / ${m.height}` : "16 / 9" }}
        >
          <VideoPlayer
            url={m.url}
            poster={posters()[videoOrdinal]?.url}
            width={m.width ?? undefined}
            height={m.height ?? undefined}
            contentType={m.contentType}
            mode="lightbox"
          />
        </div>
      );
    }
    return (
      <img
        ref={withZoom ? (el) => (shown = el as HTMLImageElement | undefined) : undefined}
        src={m.url}
        decoding="async"
        alt=""
        draggable={false}
        class={`pointer-events-none absolute max-h-full max-w-full object-contain ${extraClass}`}
        style={
          withZoom
            ? { transform: `translate(${pan().x}px, ${pan().y}px) scale(${scale()})` }
            : undefined
        }
      />
    );
  }

  const videoOrdinalCounter = -1;
  function ordinalOf(m: MediaView): number {
    const all = slides();
    let count = -1;
    for (const s of all.slice(0, all.indexOf(m) + 1)) if (isVideoKind(s.kind)) count++;
    void videoOrdinalCounter;
    return count;
  }

  return (
    <div
      class="fixed inset-0 z-50 bg-black/95"
      role="dialog"
      aria-modal="true"
      aria-label={t("lightbox.close")}
    >
      <div
        ref={(el) => (stage = el)}
        tabindex={-1}
        class="absolute inset-0 flex touch-none select-none items-center justify-center overflow-hidden outline-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <Show when={exit()}>
          {(e) =>
            renderSlide(
              slides()[e().idx],
              ordinalOf(slides()[e().idx]),
              e().dir === 1 ? "lb-exit-left" : "lb-exit-right",
              false,
            )
          }
        </Show>
        <div
          ref={(el) => (wrap = el)}
          class="flex h-full w-full items-center justify-center"
          style={{ transform: `translateX(${drag()}px)` }}
        >
          {renderSlide(
            current(),
            ordinalOf(current()),
            enterFrom() === 1 ? "lb-enter-right" : enterFrom() === -1 ? "lb-enter-left" : "lb-fade",
            !isVideoKind(current().kind),
          )}
        </div>
      </div>

      <button
        type="button"
        aria-label={t("lightbox.close")}
        class="absolute top-[max(0.75rem,env(safe-area-inset-top))] left-3 z-20 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-2"
        onClick={() => props.onClose()}
      >
        <X size={20} />
      </button>
      <Show when={slides().length > 1}>
        <CarouselArrow
          dir={-1}
          reveal="always"
          disabled={index() === 0}
          label={t("carousel.previous")}
          onActivate={() => switchTo(index() - 1)}
        />
        <CarouselArrow
          dir={1}
          reveal="always"
          disabled={index() === slides().length - 1}
          label={t("carousel.next")}
          onActivate={() => switchTo(index() + 1)}
        />
      </Show>
    </div>
  );
}

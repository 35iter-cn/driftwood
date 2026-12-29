import { createEffect, createSignal, onCleanup, onSettled, Show } from "solid-js";
import type { MediaView } from "../../shared/api";
import { hapticTick } from "../lib/haptics";
import { t } from "../lib/i18n";

const SCALE_MIN = 1;
const SCALE_MAX = 4;

export default function Lightbox(props: {
  images: MediaView[];
  start: number;
  onClose: () => void;
}) {
  const [index, setIndex] = createSignal(props.start);
  const [scale, setScale] = createSignal(SCALE_MIN);
  const [pan, setPan] = createSignal({ x: 0, y: 0 });
  let stage: HTMLDivElement | undefined;
  let shown: HTMLImageElement | undefined;
  let opener: HTMLElement | null = null;
  const pointers = new Map<number, { x: number; y: number }>();
  let single: { x: number; y: number; panX: number; panY: number; scale: number } | null = null;
  let pinch: { distance: number; scale: number } | null = null;

  function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  function resetZoom(): void {
    setScale(SCALE_MIN);
    setPan({ x: 0, y: 0 });
  }

  function switchTo(next: number): void {
    const target = clamp(next, 0, props.images.length - 1);
    if (target === index()) return;
    resetZoom();
    setIndex(target);
    hapticTick();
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
    window.addEventListener("keydown", onKey);
    stage?.focus();
    for (const offset of [-1, 1]) {
      const neighbor = props.images[index() + offset];
      if (neighbor) new Image().src = neighbor.url;
    }
  });

  createEffect(
    () => index(),
    () => {
      for (const offset of [-1, 1]) {
        const neighbor = props.images[index() + offset];
        if (neighbor) new Image().src = neighbor.url;
      }
    },
  );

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

  function onPointerDown(event: PointerEvent): void {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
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
    if (pinch && pointers.size === 2) {
      setScale(clamp((pinch.scale * distance()) / pinch.distance, SCALE_MIN, SCALE_MAX));
      return;
    }
    if (!single || pointers.size > 1) return;
    const dx = event.clientX - single.x;
    const dy = event.clientY - single.y;
    if (single.scale > 1) setPan(clampPan({ x: single.panX + dx, y: single.panY + dy }));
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
      if (event.target === stage) props.onClose();
      return;
    }
    if (start.scale === 1 && Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy)) {
      switchTo(index() + (dx < 0 ? 1 : -1));
      return;
    }
    if (dy >= 80 || (dy >= 60 && Math.abs(dy) > 2 * Math.abs(dx))) props.onClose();
  }

  const current = () => props.images[index()];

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
        class="absolute inset-0 flex items-center justify-center touch-none select-none outline-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <img
          ref={(el) => {
            shown = el as HTMLImageElement | undefined;
          }}
          src={current().url}
          decoding="async"
          alt=""
          draggable={false}
          class="lb-fade max-h-full max-w-full object-contain"
          style={{ transform: `translate(${pan().x}px, ${pan().y}px) scale(${scale()})` }}
        />
      </div>

      <span class="pointer-events-none absolute top-[max(0.75rem,env(safe-area-inset-top))] left-4 text-sm text-white/80">
        {index() + 1} / {props.images.length}
      </span>
      <button
        type="button"
        aria-label={t("lightbox.close")}
        class="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3 flex h-11 w-11 items-center justify-center rounded-full text-base leading-none text-white/80"
        onClick={props.onClose}
      >
        ×
      </button>
      <Show when={props.images.length > 1}>
        <button
          type="button"
          aria-label={t("carousel.previous")}
          class="absolute top-1/2 left-2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white/80 md:flex"
          onClick={() => switchTo(index() - 1)}
        >
          ‹
        </button>
        <button
          type="button"
          aria-label={t("carousel.next")}
          class="absolute top-1/2 right-2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white/80 md:flex"
          onClick={() => switchTo(index() + 1)}
        >
          ›
        </button>
      </Show>
    </div>
  );
}

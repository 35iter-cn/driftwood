import { createSignal, onSettled, Show } from "solid-js";
import { hapticTick } from "../lib/haptics";
import { t } from "../lib/i18n";

const EDGE = 300;
let lockRelease: (() => void) | null = null;

export default function LazyVideo(props: {
  url: string;
  poster?: string;
  width?: number;
  height?: number;
  detail?: boolean;
}) {
  const [active, setActive] = createSignal(false);
  const [muted, setMuted] = createSignal(true);
  let node: HTMLElement | undefined;
  let video: HTMLVideoElement | undefined;
  let reduced = false;

  function check(): void {
    if (active() || !node) return;
    const rect = node.getBoundingClientRect();
    const vh = window.innerHeight;
    if (rect.top < vh + EDGE && rect.bottom > -EDGE) setActive(true);
  }

  function ratio(): number {
    if (!node) return 0;
    const rect = node.getBoundingClientRect();
    const vh = window.innerHeight;
    const visible = Math.min(rect.bottom, vh) - Math.max(rect.top, 0);
    return Math.max(0, visible / rect.height);
  }

  function pauseReset(): void {
    if (!video) return;
    video.pause();
    video.currentTime = 0;
  }

  function tryPlay(): void {
    if (!video || reduced || !video.paused) return;
    if (lockRelease && lockRelease !== release) lockRelease();
    release = () => pauseReset();
    lockRelease = release;
    video.play().catch(() => undefined);
  }
  let release = (): void => {};

  function onVisibility(): void {
    if (!active() || !video) return;
    if (document.hidden || ratio() < 0.4) pauseReset();
    else if (ratio() >= 0.6) tryPlay();
  }

  onSettled(() => {
    reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    window.addEventListener("scroll", onVisibility, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    const timer = setTimeout(check, 0);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
      window.removeEventListener("scroll", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  });

  const ratioStyle = props.width && props.height ? `${props.width} / ${props.height}` : "16 / 9";

  if (props.detail) {
    return (
      <video
        controls
        preload="metadata"
        poster={props.poster}
        src={props.url}
        class="w-full rounded-xl bg-neutral object-contain"
        style={{ "aspect-ratio": ratioStyle }}
      />
    );
  }

  return (
    <div ref={(el) => (node = el)} class="relative w-full" style={{ "aspect-ratio": ratioStyle }}>
      {active() ? (
        <>
          <video
            ref={(el) => (video = el as HTMLVideoElement | undefined)}
            muted={muted()}
            playsinline
            preload="metadata"
            poster={props.poster}
            src={props.url}
            class="tap-scale absolute inset-0 h-full w-full cursor-pointer bg-neutral object-contain"
            onClick={() => {
              hapticTick();
              if (reduced && video?.paused) void video.play().catch(() => undefined);
              else setMuted((m) => !m);
            }}
          />
          <Show when={!muted()}>
            <span class="badge badge-neutral badge-sm absolute top-2 right-2">
              {t("media.soundOn")}
            </span>
          </Show>
          <Show when={muted()}>
            <span class="pointer-events-none absolute top-2 right-2 text-[10px] text-white/60">
              {t("media.soundOff")}
            </span>
          </Show>
        </>
      ) : (
        <div class="absolute inset-0 bg-base-300" aria-hidden="true" />
      )}
    </div>
  );
}

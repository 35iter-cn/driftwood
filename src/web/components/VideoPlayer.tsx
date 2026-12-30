import { Maximize, Pause, Play, Volume2, VolumeX } from "@lucide/solid";
import { createEffect, createSignal, onCleanup, onSettled, Show } from "solid-js";
import { hapticTick } from "../lib/haptics";
import { t } from "../lib/i18n";

const EDGE = 300;
const NATIVE_HLS =
  typeof document !== "undefined" &&
  document.createElement("video").canPlayType("application/vnd.apple.mpegurl") !== "";
let lockRelease: (() => void) | null = null;
let release: () => void = () => {};

function fmt(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export default function VideoPlayer(props: {
  url: string;
  poster?: string;
  width?: number;
  height?: number;
  contentType?: string;
  mode: "inline" | "lightbox";
}) {
  const [active, setActive] = createSignal(props.mode === "lightbox");
  const [playing, setPlaying] = createSignal(false);
  const [muted, setMuted] = createSignal(true);
  const [volume, setVolume] = createSignal(0.8);
  const [time, setTime] = createSignal(0);
  const [duration, setDuration] = createSignal(0);
  const [videoEl, setVideoEl] = createSignal<HTMLVideoElement | undefined>(undefined);
  let shell: HTMLElement | undefined;
  let video: HTMLVideoElement | undefined;
  let reduced = false;

  const hlsManaged = props.contentType === "application/vnd.apple.mpegurl" && !NATIVE_HLS;

  createEffect(
    () => (hlsManaged ? videoEl() : undefined),
    (el) => {
      if (!el) return;
      let disposed = false;
      let hls:
        | {
            loadSource(url: string): void;
            attachMedia(media: HTMLMediaElement): void;
            destroy(): void;
          }
        | undefined;
      void import("hls.js").then(({ default: Hls }) => {
        if (disposed || videoEl() !== el) return;
        hls = new Hls({});
        hls.loadSource(props.url);
        hls.attachMedia(el);
      });
      onCleanup(() => {
        disposed = true;
        hls?.destroy();
      });
    },
  );

  function check(): void {
    if (props.mode !== "inline" || active() || !shell) return;
    const rect = shell.getBoundingClientRect();
    const vh = window.innerHeight;
    if (rect.top < vh + EDGE && rect.bottom > -EDGE) setActive(true);
  }

  function ratio(): number {
    if (!shell) return 0;
    const rect = shell.getBoundingClientRect();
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

  function onVisibility(): void {
    if (props.mode !== "inline" || !active() || !video) return;
    if (document.hidden || ratio() < 0.4) pauseReset();
    else if (ratio() >= 0.6) tryPlay();
  }

  function togglePlay(event: PointerEvent | MouseEvent): void {
    event.stopPropagation();
    hapticTick();
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }

  function onTime(): void {
    setTime(video?.currentTime ?? 0);
    setDuration(video?.duration ?? 0);
    setPlaying(!(video?.paused ?? true));
  }

  onSettled(() => {
    reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (props.mode === "lightbox") {
      void video?.play().catch(() => {
        setMuted(true);
        void video?.play().catch(() => undefined);
      });
    }
    if (props.mode === "inline") {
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
    }
    return undefined;
  });

  const ratioStyle = props.width && props.height ? `${props.width} / ${props.height}` : undefined;

  const toggleFullscreen = (): void => {
    if (!shell || !video) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    const iosVideo = video as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
    if (typeof shell.requestFullscreen === "function") {
      void shell
        .requestFullscreen()
        .catch(() => {
          if (iosVideo.webkitEnterFullscreen) iosVideo.webkitEnterFullscreen();
        })
        .catch(() => undefined);
    } else if (iosVideo.webkitEnterFullscreen) {
      iosVideo.webkitEnterFullscreen();
    }
  };

  return (
    <div
      ref={(el) => (shell = el)}
      class="group/vp relative h-full w-full bg-neutral"
      style={ratioStyle ? { "aspect-ratio": ratioStyle } : undefined}
    >
      <Show when={active()}>
        <video
          ref={(el) => {
            video = el as HTMLVideoElement | undefined;
            setVideoEl(video);
          }}
          muted={muted()}
          playsinline
          preload="metadata"
          poster={props.poster}
          src={hlsManaged ? undefined : props.url}
          class="absolute inset-0 h-full w-full bg-neutral object-contain"
          onTimeUpdate={onTime}
          onPlay={onTime}
          onPause={onTime}
        />
      </Show>

      <Show when={props.mode === "inline" && active()}>
        <div class="pointer-events-none absolute right-2 bottom-2 z-10 flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-white backdrop-blur-sm">
          <button
            type="button"
            aria-label={playing() ? t("player.pause") : t("player.play")}
            class="pointer-events-auto inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/20"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => togglePlay(e)}
          >
            {playing() ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <span class="tabular-nums">
            {playing() && duration() - time() > 0
              ? `-${fmt(duration() - time())}`
              : fmt(duration())}
          </span>
        </div>
      </Show>

      <Show when={props.mode === "lightbox"}>
        <div
          class="player-bar pointer-events-auto absolute inset-x-0 bottom-0 z-10 flex flex-col gap-2 bg-gradient-to-t from-black/75 to-transparent px-4 pt-8 pb-2 opacity-100 transition-opacity duration-150 md:opacity-0 md:group-hover/vp:opacity-100 md:focus-within:opacity-100"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <input
            type="range"
            aria-label={t("player.seek")}
            min={0}
            max={duration() || 0}
            step={0.1}
            value={time()}
            class="h-1 w-full accent-white"
            onInput={(e) => {
              const v = Number((e.target as HTMLInputElement).value);
              setTime(v);
              if (video) video.currentTime = v;
            }}
          />
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <button
                type="button"
                aria-label={playing() ? t("player.pause") : t("player.play")}
                class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-white hover:bg-white/20"
                onClick={(e) => togglePlay(e)}
              >
                {playing() ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <span class="shrink-0 text-white tabular-nums">
                {duration() - time() > 0 ? `-${fmt(duration() - time())}` : fmt(time())}
              </span>
            </div>
            <div class="relative flex items-center gap-2">
              <fieldset
                aria-label={t("player.volume")}
                class="group/volb absolute top-1/2 right-10 z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-end overflow-hidden rounded-full bg-transparent transition-all duration-200 ease-out hover:w-36 hover:bg-white/15 md:flex"
              >
                <input
                  type="range"
                  aria-label={t("player.volume")}
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume()}
                  class="mx-2 h-1 w-24 shrink-0 accent-white opacity-0 transition-opacity delay-75 group-hover/volb:opacity-100"
                  onInput={(e) => {
                    const v = Number((e.target as HTMLInputElement).value);
                    setVolume(v);
                    setMuted(v === 0);
                    if (video) video.volume = v;
                  }}
                />
                <button
                  type="button"
                  aria-label={muted() ? t("player.unmute") : t("player.mute")}
                  class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-white"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMuted((m) => !m);
                    if (video) video.volume = volume();
                  }}
                >
                  {muted() ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
              </fieldset>
              <button
                type="button"
                aria-label={muted() ? t("player.unmute") : t("player.mute")}
                class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-white transition-colors hover:bg-white/20 md:hidden"
                onClick={(e) => {
                  e.stopPropagation();
                  setMuted((m) => !m);
                  if (video) video.volume = volume();
                }}
              >
                {muted() ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
              <button
                type="button"
                aria-label={t("player.fullscreen")}
                class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-white transition-colors hover:bg-white/20"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFullscreen();
                }}
              >
                <Maximize size={16} />
              </button>
            </div>
          </div>
        </div>
      </Show>

      <Show when={props.mode === "inline" && !active()}>
        <div class="absolute inset-0 bg-base-300" aria-hidden="true" />
      </Show>
    </div>
  );
}

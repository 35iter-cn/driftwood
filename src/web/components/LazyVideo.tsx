import { createSignal, onCleanup } from "solid-js";

const EDGE = 300;

// Videos stay unmounted until near the viewport: a feed of archived clips
// should not pull metadata for every card up front. Driven by timers and
// event listeners rather than requestAnimationFrame or IntersectionObserver:
// both stall while the tab is hidden, which would leave the feed empty-looking
// until the window regains focus.
//
// The container carries the video's native aspect ratio (like a YouTube player
// box), so the mounted element fills it edge to edge; without stored
// dimensions we fall back to 16:9 letterboxed on a neutral backdrop.
export default function LazyVideo(props: {
  url: string;
  poster?: string;
  width?: number;
  height?: number;
}) {
  const [active, setActive] = createSignal(false);
  let node: HTMLElement | undefined;

  function check(): void {
    if (active() || !node) return;
    const rect = node.getBoundingClientRect();
    const vh = window.innerHeight;
    if (rect.top < vh + EDGE && rect.bottom > -EDGE) setActive(true);
  }

  const timer = setTimeout(check, 0);
  window.addEventListener("scroll", check, { passive: true });
  window.addEventListener("resize", check);
  document.addEventListener("visibilitychange", check);
  onCleanup(() => {
    clearTimeout(timer);
    window.removeEventListener("scroll", check);
    window.removeEventListener("resize", check);
    document.removeEventListener("visibilitychange", check);
  });

  const ratio = props.width && props.height ? `${props.width} / ${props.height}` : "16 / 9";

  return (
    <div ref={(el) => (node = el)} class="relative w-full" style={{ "aspect-ratio": ratio }}>
      {active() ? (
        <video
          controls
          preload="metadata"
          poster={props.poster}
          src={props.url}
          class="absolute inset-0 h-full w-full bg-neutral object-contain"
        />
      ) : (
        <div class="absolute inset-0 bg-base-300" aria-hidden="true" />
      )}
    </div>
  );
}

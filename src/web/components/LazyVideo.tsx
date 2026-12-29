import { createSignal, onCleanup } from "solid-js";

const EDGE = 300;

// Videos stay unmounted until near the viewport: a feed of archived clips
// should not pull metadata for every card up front. Driven by timers and
// event listeners rather than requestAnimationFrame or IntersectionObserver:
// both stall while the tab is hidden, which would leave the feed empty-looking
// until the window regains focus.
export default function LazyVideo(props: { url: string }) {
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

  return (
    <div ref={(el) => (node = el)} class="relative">
      {active() ? (
        <video controls preload="metadata" src={props.url} class="w-full max-h-[28rem]" />
      ) : (
        <div class="aspect-video w-full bg-base-300" aria-hidden="true" />
      )}
    </div>
  );
}

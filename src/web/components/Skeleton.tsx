import { For, Show } from "solid-js";

export default function Skeleton(props: { cards?: number; media?: boolean }) {
  const cards = props.cards ?? 2;
  return (
    <div class="flex flex-col gap-6" aria-hidden="true">
      <For each={Array.from({ length: cards })}>
        {() => (
          <div class="flex flex-col gap-3">
            <div class="flex items-center gap-3">
              <span class="sk sk-circle" />
              <span class="flex grow flex-col gap-1.5">
                <span class="sk sk-line w-32" />
                <span class="sk sk-line w-24" />
              </span>
            </div>
            <span class="sk sk-line w-full max-w-md" />
            <Show when={props.media}>
              <span class="sk sk-block aspect-video w-full" />
            </Show>
          </div>
        )}
      </For>
    </div>
  );
}

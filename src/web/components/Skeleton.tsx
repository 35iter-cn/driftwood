import { For } from "solid-js";

export default function Skeleton(props: { cards?: number }) {
  const cards = props.cards ?? 2;
  return (
    <div class="divide-y divide-base-200" aria-hidden="true">
      <For each={Array.from({ length: cards })}>
        {() => (
          <article class="timeline-item">
            <div class="flex flex-col gap-4">
              <div class="flex items-center gap-2">
                <span class="sk sk-circle" />
                <span class="flex grow flex-col gap-1">
                  <span class="sk" style={{ height: "20px", width: "8rem" }} />
                  <span class="sk" style={{ height: "21px", width: "6rem" }} />
                </span>
              </div>
              <span class="sk block w-full" style={{ height: "24px" }} />
              <span class="sk sk-block w-full" style={{ "aspect-ratio": "16 / 9" }} />
              <div class="flex items-center justify-between pt-1">
                <span class="sk" style={{ height: "32px", width: "7rem" }} />
                <span class="sk" style={{ height: "32px", width: "4.5rem" }} />
              </div>
            </div>
          </article>
        )}
      </For>
    </div>
  );
}

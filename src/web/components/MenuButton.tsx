import { MoreHorizontal } from "@lucide/solid";
import type { Component } from "solid-js";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { hapticTick } from "../lib/haptics";
import { t } from "../lib/i18n";

export type MenuItem = {
  key: string;
  label: string;
  icon?: Component<{ size?: number }> | undefined;
  run: () => Promise<void> | void;
  feedback?: boolean;
};

export default function MenuButton(props: { items: MenuItem[] }) {
  const [open, setOpen] = createSignal(false);
  const [copied, setCopied] = createSignal<string | null>(null);
  let panel: HTMLElement | undefined;

  function close(): void {
    setOpen(false);
  }

  function onOutside(event: PointerEvent): void {
    if (panel && event.target instanceof Node && !panel.contains(event.target)) close();
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === "Escape") close();
  }

  async function activate(item: MenuItem): Promise<void> {
    close();
    await item.run();
    if (item.feedback) {
      setCopied(item.key);
      setTimeout(() => setCopied(null), 1500);
    }
  }

  const toggle = (): void => {
    hapticTick();
    setOpen((o) => !o);
    if (!open()) {
      window.addEventListener("pointerdown", onOutside);
      window.addEventListener("keydown", onKey);
    } else {
      window.removeEventListener("pointerdown", onOutside);
      window.removeEventListener("keydown", onKey);
    }
  };

  onCleanup(() => {
    window.removeEventListener("pointerdown", onOutside);
    window.removeEventListener("keydown", onKey);
  });

  return (
    <div class="relative" ref={(el) => (panel = el)}>
      <button
        type="button"
        aria-label={t("menu.more")}
        aria-expanded={open() ? "true" : "false"}
        class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-base-content/10 hover:text-base-content focus-visible:outline-2"
        onClick={toggle}
      >
        <MoreHorizontal size={16} />
      </button>
      <Show when={open()}>
        <ul class="absolute top-full right-0 z-20 mt-1 w-56 max-w-[calc(100vw-1rem)] rounded-box border border-base-200 bg-base-100 p-1 shadow-md">
          <For each={props.items}>
            {(item) => (
              <li>
                <button
                  type="button"
                  class="flex w-full cursor-pointer items-center gap-2 rounded-md px-4 py-2 text-left hover:bg-base-200"
                  onClick={() => void activate(item)}
                >
                  {copied() === item.key ? (
                    <span class="text-green-600">✓</span>
                  ) : item.icon ? (
                    <item.icon size={15} />
                  ) : null}
                  <span>{copied() === item.key ? t("menu.copied") : item.label}</span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}

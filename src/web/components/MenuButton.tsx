import { createSignal, For, onCleanup, Show } from "solid-js";
import { hapticTick } from "../lib/haptics";
import { t } from "../lib/i18n";

export type MenuItem = {
  key: string;
  label: string;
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
        class="btn btn-circle h-11 w-11"
        onClick={toggle}
      >
        ⋯
      </button>
      <Show when={open()}>
        <ul class="absolute right-0 z-20 mt-1 w-56 rounded-box border border-base-200 bg-base-100 p-1 shadow-lg">
          <For each={props.items}>
            {(item) => (
              <li>
                <button
                  type="button"
                  class="w-full justify-start px-3 py-2 text-left text-sm"
                  onClick={() => void activate(item)}
                >
                  {copied() === item.key ? `✓ ${t("menu.copied")}` : item.label}
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}

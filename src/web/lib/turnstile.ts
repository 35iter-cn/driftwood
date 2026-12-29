interface TurnstileApi {
  render(element: HTMLElement, options: Record<string, unknown>): string;
  execute(widgetId: string, options?: { action?: string }): Promise<string | undefined>;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let scriptPromise: Promise<void> | null = null;
let container: HTMLElement | null = null;
let widgetIdBySitekey = new Map<string, string>();

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= (() => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("turnstile-script-load-failed"));
    document.head.appendChild(script);
    return promise;
  })();
  return scriptPromise;
}

async function ensureWidget(sitekey: string): Promise<{ api: TurnstileApi; id: string }> {
  await loadScript();
  const api = window.turnstile;
  if (!api) throw new Error("turnstile-missing");
  let id = widgetIdBySitekey.get(sitekey);
  if (!id) {
    container ??= Object.assign(document.createElement("div"), {
      style: "position:absolute;width:0;height:0;overflow:hidden",
    });
    if (!container.isConnected) document.body.appendChild(container);
    id = api.render(container, { sitekey, size: "invisible" });
    widgetIdBySitekey.set(sitekey, id);
  }
  return { api, id };
}

export async function executeTurnstile(
  sitekey: string | null | undefined,
  action: string,
): Promise<string | null> {
  if (!sitekey) return null;
  try {
    const { api, id } = await ensureWidget(sitekey);
    const token = await api.execute(id, { action });
    return token ?? null;
  } catch {
    return null;
  }
}

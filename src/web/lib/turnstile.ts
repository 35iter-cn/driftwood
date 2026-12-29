interface TurnstileApi {
  render(element: HTMLElement, options: Record<string, unknown>): string;
  execute(widgetId: string, options?: { action?: string }): Promise<string | undefined>;
  reset?(widgetId: string): void;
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
const widgetIdBySitekey = new Map<string, string>();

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
      // Offscreen but with real dimensions: a 0x0 host leaves the challenge
      // iframe unable to lay out, and execute() then never resolves.
      style: "position:fixed;left:-9999px;top:0;width:304px;height:78px;",
    });
    if (!container.isConnected) document.body.appendChild(container);
    // No `size`: current api.js rejects "invisible"; the invisible behavior
    // comes from the widget mode configured in the Cloudflare dashboard.
    id = api.render(container, { sitekey });
    widgetIdBySitekey.set(sitekey, id);
  }
  return { api, id };
}

export async function executeTurnstile(
  sitekey: string | null | undefined,
  action: string,
): Promise<string | null> {
  if (!sitekey) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { api, id } = await ensureWidget(sitekey);
      const token = await api.execute(id, { action });
      if (token) return token;
      api.reset?.(id);
    } catch {
      /* retry below */
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return null;
}

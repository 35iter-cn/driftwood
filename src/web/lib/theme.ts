const KEY = "driftwood-theme";

export type ThemePref = "light" | "dark";

function stored(): ThemePref | null {
  if (typeof localStorage === "undefined") return null;
  const value = localStorage.getItem(KEY);
  return value === "light" || value === "dark" ? value : null;
}

function systemDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(pref: ThemePref | null): void {
  // The token overrides live on html[data-theme], so the attribute must always
  // carry a resolved value — fall back to the OS preference when unset.
  document.documentElement.dataset.theme = pref ?? (systemDark() ? "dark" : "light");
}

export function initTheme(): void {
  if (typeof window === "undefined") return;
  applyTheme(stored());
  // Without a manual choice, keep following the OS live.
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (!stored()) applyTheme(null);
  });
}

export function cycleTheme(): ThemePref {
  const current = stored() ?? (systemDark() ? "dark" : "light");
  const next: ThemePref = current === "dark" ? "light" : "dark";
  localStorage.setItem(KEY, next);
  applyTheme(next);
  return next;
}

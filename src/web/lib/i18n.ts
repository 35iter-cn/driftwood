import { createSignal } from "solid-js";
import { en } from "../strings/en";
import { zh } from "../strings/zh";

export type Locale = "en" | "zh";

const DICTIONARIES: Record<Locale, Record<string, string>> = { en, zh };
const STORAGE_KEY = "driftwood-lang";

function detect(): Locale {
  const stored = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
  if (stored === "en" || stored === "zh") return stored;
  // English is the house default; browser language only matters after a
  // deliberate switch, which persists here.
  return "en";
}

const [locale, setLocaleSignal] = createSignal<Locale>(detect());

export function t(key: keyof typeof en | string): string {
  return DICTIONARIES[locale()][key] ?? DICTIONARIES.en[key] ?? key;
}

export function useLocale(): [() => Locale, (next: Locale) => void] {
  return [
    locale,
    (next: Locale) => {
      localStorage.setItem(STORAGE_KEY, next);
      setLocaleSignal(next);
    },
  ];
}

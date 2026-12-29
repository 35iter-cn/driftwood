import { t, useLocale } from "../lib/i18n";
import { cycleTheme } from "../lib/theme";

export default function SiteFooter() {
  const [locale, setLocale] = useLocale();
  return (
    <footer class="mx-auto flex w-full max-w-[44rem] flex-col gap-2 px-4 text-xs opacity-60 sm:flex-row sm:items-center sm:justify-between">
      <span>{t("footer.nonprofit")}</span>
      <div class="flex gap-3">
        <a href="https://github.com/35iter-cn/driftwood" target="_blank" rel="noreferrer">
          {t("footer.source")}
        </a>
        <button type="button" class="link" onClick={() => cycleTheme()}>
          {t("theme.toggle")}
        </button>
        <button
          type="button"
          class="link"
          onClick={() => setLocale(locale() === "zh" ? "en" : "zh")}
        >
          {t("lang.switch")}
        </button>
      </div>
    </footer>
  );
}

import { Title } from "@solidjs/meta";
import { useLocation } from "@solidjs/router";
import { Loading, onSettled } from "solid-js";
import { Router } from "./router";
import SiteFooter from "./web/components/SiteFooter";
import Skeleton from "./web/components/Skeleton";
import { t } from "./web/lib/i18n";
import { initTheme } from "./web/lib/theme";
import "./app.css";

initTheme();

export default function App() {
  onSettled(() => {
    document.getElementById("boot-skeleton")?.remove();
  });
  return (
    <Router>
      {(props) => {
        const location = useLocation();
        return (
          <>
            <Title>Driftwood</Title>
            <header class="navbar bg-base-100 border-b border-base-200 px-0">
              <div class="mx-auto flex w-full max-w-[44rem] items-center justify-between px-4">
                <a href="/" class="font-semibold tracking-tight">
                  Driftwood
                </a>
                <nav class="flex gap-4">
                  <a href="/" class={location.pathname === "/" ? "text-accent" : undefined}>
                    {t("nav.timeline")}
                  </a>
                  <a
                    href="/about"
                    class={location.pathname.startsWith("/about") ? "text-accent" : undefined}
                  >
                    {t("nav.about")}
                  </a>
                </nav>
              </div>
            </header>
            <Loading
              fallback={
                <main class="mx-auto w-full max-w-[44rem] space-y-3 px-4 py-6">
                  <Skeleton cards={2} />
                </main>
              }
            >
              {props.children}
            </Loading>
            <SiteFooter />
          </>
        );
      }}
    </Router>
  );
}

import { Title } from "@solidjs/meta";
import { useLocation } from "@solidjs/router";
import { Loading, onSettled } from "solid-js";
import { Router } from "./router";
import SiteFooter from "./web/components/SiteFooter";
import Skeleton from "./web/components/Skeleton";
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
            <header class="navbar bg-base-100 border-b border-base-200">
              <div class="mx-auto flex w-full max-w-[44rem] items-center justify-between px-4">
                <a href="/" class="text-lg font-bold tracking-tight">
                  Driftwood
                </a>
                <nav class="flex gap-3 text-sm">
                  <a
                    href="/"
                    class={location.pathname === "/" ? "font-semibold text-accent" : undefined}
                  >
                    Timeline
                  </a>
                  <a
                    href="/about"
                    class={
                      location.pathname.startsWith("/about")
                        ? "font-semibold text-accent"
                        : undefined
                    }
                  >
                    About
                  </a>
                </nav>
              </div>
            </header>
            <Loading
              fallback={
                <main class="mx-auto w-full max-w-[44rem] space-y-3 px-4 py-6">
                  <Skeleton cards={2} media />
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

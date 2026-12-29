import { Title } from "@solidjs/meta";
import { useLocation } from "@solidjs/router";
import { Loading } from "solid-js";
import { Router } from "./router";
import SiteFooter from "./web/components/SiteFooter";
import { initTheme } from "./web/lib/theme";
import "./app.css";

initTheme();

export default function App() {
  return (
    <Router>
      {(props) => {
        const location = useLocation();
        return (
          <>
            <Title>Driftwood</Title>
            <header class="navbar bg-base-100 border-b border-base-200">
              <div class="mx-auto flex w-full max-w-4xl items-center justify-between px-4">
                <a href="/" class="font-display text-lg tracking-tight font-bold">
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
            <Loading fallback={<main class="p-8">Loading…</main>}>{props.children}</Loading>
            <SiteFooter />
          </>
        );
      }}
    </Router>
  );
}

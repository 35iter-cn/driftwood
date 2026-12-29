import { HydrationScript } from "@solidjs/web";
import type { ParentProps } from "solid-js";

// The document shell (the index.html replacement), picked up by the
// src/Document.* convention; it must render the full <html> and ships no
// client JS. <HydrationScript /> is stripped from the prerendered shell in
// client mode and activates under `ssr: true`. Delete this file to fall
// back to the plugin's built-in shell.
export default function Document(props: ParentProps) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" />
        <title>Driftwood</title>
        <style>
          {`.sk{background:#bcc7c0;border-radius:.375rem;animation:sk-pulse 1.6s ease-in-out infinite}html[data-theme="dark"] .sk{background:#33403b}.sk-circle{width:2.5rem;height:2.5rem;flex-shrink:0;border-radius:9999px}.sk-line{display:block;height:.75rem}.sk-block{border-radius:.75rem}@keyframes sk-pulse{50%{opacity:.55}}#boot-skeleton .cardish{border:1px solid rgba(0,0,0,.1);border-radius:.75rem;padding:1rem;display:flex;flex-direction:column;gap:.75rem}`}
        </style>
        {/* Resolves the theme before first paint: saved choice, else OS preference. */}
        <script>
          {`(function(){try{var s=localStorage.getItem("driftwood-theme");var d=s==="dark"||(s===null&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){document.documentElement.dataset.theme="light"}})();`}
        </script>
        <HydrationScript />
      </head>
      <body>
        <div id="boot-skeleton">
          <div class="mx-auto flex w-full max-w-[44rem] flex-col gap-4 px-4 pt-6">
            <div class="cardish">
              <span class="sk sk-line" style="width: 14rem" />
              <span class="sk sk-block" style="height: 2.5rem" />
            </div>
            <span class="sk sk-line" style="width: 7rem" />
            <div class="flex flex-col gap-3">
              <div class="flex items-center gap-3">
                <span class="sk sk-circle" />
                <span class="flex grow flex-col gap-1.5">
                  <span class="sk sk-line" style="width: 8rem" />
                  <span class="sk sk-line" style="width: 6rem" />
                </span>
              </div>
              <span class="sk sk-line" style="width: 100%; max-width: 28rem" />
              <span class="sk sk-block" style="aspect-ratio: 16 / 9" />
            </div>
            <div class="flex flex-col gap-3">
              <div class="flex items-center gap-3">
                <span class="sk sk-circle" />
                <span class="flex grow flex-col gap-1.5">
                  <span class="sk sk-line" style="width: 8rem" />
                  <span class="sk sk-line" style="width: 6rem" />
                </span>
              </div>
              <span class="sk sk-block" style="aspect-ratio: 4 / 3" />
            </div>
          </div>
        </div>
        {props.children}
      </body>
    </html>
  );
}

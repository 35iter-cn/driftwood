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
          <div style="max-width:44rem;margin:0 auto;padding:1.5rem 1rem;display:flex;flex-direction:column;gap:.75rem">
            <div style="border:1px solid rgba(0,0,0,.1);border-radius:.75rem;padding:1rem;display:flex;flex-direction:column;gap:.75rem">
              <span class="sk" style="display:block;height:20px;width:14rem"></span>
              <div style="display:flex;gap:.5rem">
                <span class="sk" style="height:40px;flex:1 1 0%"></span>
                <span class="sk" style="height:40px;width:7rem;border-radius:.5rem"></span>
              </div>
            </div>
            <span class="sk" style="display:block;height:28px;width:7rem"></span>
            <div style="display:flex;flex-direction:column">
              <article style="padding-block:.75rem;display:flex;flex-direction:column;gap:.75rem">
                <div style="display:flex;align-items:center;gap:.75rem">
                  <span class="sk sk-circle"></span>
                  <span style="display:flex;flex-direction:column;gap:.375rem;flex:1 1 0%">
                    <span class="sk" style="display:block;height:20px;width:8rem"></span>
                    <span class="sk" style="display:block;height:21px;width:6rem"></span>
                  </span>
                </div>
                <span
                  class="sk"
                  style="display:block;height:24px;width:100%;max-width:28rem"
                ></span>
                <span
                  class="sk"
                  style="display:block;width:100%;aspect-ratio:16/9;border-radius:.75rem"
                ></span>
                <div style="display:flex;justify-content:space-between;padding-top:.25rem">
                  <span class="sk" style="height:32px;width:7rem"></span>
                  <span class="sk" style="height:32px;width:4.5rem"></span>
                </div>
              </article>
              <article style="padding-block:.75rem;border-top:1px solid rgba(0,0,0,.08);display:flex;flex-direction:column;gap:.75rem">
                <div style="display:flex;align-items:center;gap:.75rem">
                  <span class="sk sk-circle"></span>
                  <span style="display:flex;flex-direction:column;gap:.375rem;flex:1 1 0%">
                    <span class="sk" style="display:block;height:20px;width:8rem"></span>
                    <span class="sk" style="display:block;height:21px;width:6rem"></span>
                  </span>
                </div>
                <span
                  class="sk"
                  style="display:block;height:24px;width:100%;max-width:28rem"
                ></span>
                <span
                  class="sk"
                  style="display:block;width:100%;aspect-ratio:16/9;border-radius:.75rem"
                ></span>
                <div style="display:flex;justify-content:space-between;padding-top:.25rem">
                  <span class="sk" style="height:32px;width:7rem"></span>
                  <span class="sk" style="height:32px;width:4.5rem"></span>
                </div>
              </article>
            </div>
          </div>
        </div>
        {props.children}
      </body>
    </html>
  );
}

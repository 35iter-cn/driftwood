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
        {/* Applies a saved theme choice before first paint to avoid a flash. */}
        <script>
          {`(function(){try{var v=localStorage.getItem("driftwood-theme");if(v==="light"||v==="dark")document.documentElement.dataset.theme=v}catch(e){}})();`}
        </script>
        <HydrationScript />
      </head>
      <body>{props.children}</body>
    </html>
  );
}

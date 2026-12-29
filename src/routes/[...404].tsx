import { Title } from "@solidjs/meta";
import type { RouteDefinition } from "@solidjs/router";
import { httpStatus } from "@solidjs/web";

export const route = {
  preload: () => httpStatus(404),
} satisfies RouteDefinition;

export default function NotFound() {
  return (
    <main class="mx-auto w-full max-w-4xl space-y-3 px-4 py-10">
      <Title>Not found — Driftwood</Title>
      <h1 class="text-xl font-semibold">Page not found</h1>
      <a href="/" class="link link-primary text-sm">
        ← Back to timeline
      </a>
    </main>
  );
}

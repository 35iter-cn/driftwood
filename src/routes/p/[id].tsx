import { Title } from "@solidjs/meta";
import { useParams } from "@solidjs/router";

export default function PostPage() {
  const params = useParams();
  return (
    <main class="mx-auto w-full max-w-4xl space-y-4 px-4 py-6">
      <Title>Entry — Driftwood</Title>
      <article class="card border border-base-200 bg-base-100">
        <div class="card-body gap-3 p-4">
          <h2 class="font-mono text-sm">{params.id}</h2>
          <p class="text-sm opacity-60">Full entry rendering lands with P-5.</p>
          <a href="/" class="link link-primary text-sm">
            ← Back to timeline
          </a>
        </div>
      </article>
    </main>
  );
}

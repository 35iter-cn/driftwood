import { Title } from "@solidjs/meta";
import { createSignal } from "solid-js";
import { z } from "zod";

const SubmitOutcomeSchema = z.object({
  status: z.number(),
  id: z.string().optional(),
  error: z.string().optional(),
  post: z.object({ status: z.string().optional() }).optional(),
});

export default function TimelinePage() {
  const [url, setUrl] = createSignal("");
  const [status, setStatus] = createSignal<string | null>(null);

  async function submit(event: Event) {
    event.preventDefault();
    setStatus("submitting");
    try {
      const res = await fetch("/api/links", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: url() }),
      });
      const parsed = SubmitOutcomeSchema.safeParse(await res.json());
      if (!parsed.success) throw new Error(`unexpected response (${res.status})`);
      const body = parsed.data;
      if (!res.ok || body.error) throw new Error(body.error ?? String(res.status));
      setStatus(`accepted: ${body.post?.status ?? "pending"}${body.id ? ` (${body.id})` : ""}`);
      setUrl("");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <main class="mx-auto w-full max-w-4xl space-y-4 px-4 py-6">
      <Title>Timeline — Driftwood</Title>
      <section class="card border border-base-200 bg-base-100">
        <div class="card-body gap-3 p-4">
          <h2 class="text-sm font-semibold">Archive a post to the timeline</h2>
          <form class="flex flex-col gap-2 sm:flex-row" onSubmit={submit}>
            <input
              class="input input-bordered grow"
              placeholder="Paste a post link — x.com/… , youtube.com/…"
              value={url()}
              onInput={(e) => setUrl(e.currentTarget.value)}
            />
            <button class="btn btn-primary" type="submit">
              Archive it
            </button>
          </form>
          {status() && <p class="text-xs opacity-70">{status()}</p>}
        </div>
      </section>
      <section class="text-sm opacity-60">Public feed lands with P-2.</section>
    </main>
  );
}

import { execFileSync } from "node:child_process";

const PROD = "https://driftwood.35iter.cn";
const POLL_INTERVAL_MS = 5_000;
const WATCH_TIMEOUT_MS = 20 * 60_000;

interface TargetPost {
  id: string;
  source_url: string;
  status: string;
  hidden_at: number | null;
}

function d1(command: string): unknown[] {
  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) execFileSync("sleep", [String(attempt)]);
    try {
      const out = execFileSync(
        "pnpm",
        ["wrangler", "d1", "execute", "driftwood-db", "--remote", "--json", "--command", command],
        { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      );
      const parsed = (JSON.parse(out) as Array<{ results?: unknown[] }>) || [];
      return parsed[0]?.results ?? [];
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(`d1 failed after retries: ${lastError}`);
}

function quote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

async function submit(post: TargetPost): Promise<void> {
  d1(`DELETE FROM media WHERE post_id = ${quote(post.id)}`);
  d1(
    `UPDATE posts SET status = 'failed', fail_reason = 'storage_error' WHERE id = ${quote(post.id)}`,
  );
  const res = await fetch(`${PROD}/api/links`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: post.source_url }),
  });
  if (!res.ok) throw new Error(`submit-http-${res.status}`);
}

async function watch(pending: Map<string, TargetPost>): Promise<void> {
  const ids = [...pending.keys()];
  const deadline = Date.now() + WATCH_TIMEOUT_MS;
  while (pending.size > 0 && Date.now() < deadline) {
    const rows = d1(
      `SELECT id, status FROM posts WHERE id IN (${ids.map(quote).join(", ")})`,
    ) as Array<{ id: string; status: string }>;
    for (const row of rows) {
      if (row.status !== "ready" && row.status !== "failed") continue;
      const post = pending.get(row.id);
      if (!post) continue;
      let outcome = `ingest-${row.status}`;
      if (row.status === "ready" && post.status === "hidden" && post.hidden_at !== null) {
        d1(
          `UPDATE posts SET status = 'hidden', hidden_at = ${post.hidden_at} WHERE id = ${quote(post.id)}`,
        );
        outcome = "refetched-kept-hidden";
      } else if (row.status === "ready") {
        outcome = "refetched";
      }
      console.log(`${post.id}  ${outcome}  (${post.source_url})`);
      pending.delete(row.id);
    }
    if (pending.size > 0) await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  for (const post of pending.values()) {
    console.log(`${post.id}  watch-timeout  (${post.source_url})`);
  }
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const targets = d1(
    `SELECT p.id, p.source_url, p.status, p.hidden_at FROM posts p
     WHERE p.platform = 'twitter'
       AND NOT EXISTS (SELECT 1 FROM media m2 WHERE m2.post_id = p.id AND m2.kind = 'hls')
       AND (EXISTS (SELECT 1 FROM media m WHERE m.post_id = p.id AND m.kind = 'video')
         OR p.video_degraded = 1)`,
  ) as TargetPost[];

  console.log(`${targets.length} post(s) to refetch${dryRun ? " (dry run)" : ""}`);
  if (dryRun) {
    for (const post of targets) console.log(`${post.id}  would-refetch  (${post.source_url})`);
    return;
  }

  const pending = new Map<string, TargetPost>();
  for (const post of targets) {
    try {
      await submit(post);
      pending.set(post.id, post);
      console.log(`${post.id}  submitted  (${post.source_url})`);
    } catch (err) {
      console.log(
        `${post.id}  submit-error: ${err instanceof Error ? err.message : String(err)}  (${post.source_url})`,
      );
    }
  }
  await watch(pending);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

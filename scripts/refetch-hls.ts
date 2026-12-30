import { execFileSync } from "node:child_process";

const PROD = "https://driftwood.35iter.cn";
const POLL_INTERVAL_MS = 5_000;
const POLL_TIMEOUT_MS = 12 * 60_000;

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
      const parsed = JSON.parse(out) as Array<{ results?: unknown[] }>;
      return parsed[0]?.results ?? [];
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(`d1 failed after retries: ${lastError}`);
}

async function refetch(post: TargetPost, dryRun: boolean): Promise<string> {
  if (dryRun) return "would-refetch";
  d1(`DELETE FROM media WHERE post_id = '${post.id}'`);
  d1(`UPDATE posts SET status = 'failed', fail_reason = 'storage_error' WHERE id = '${post.id}'`);
  const res = await fetch(`${PROD}/api/links`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: post.source_url }),
  });
  if (!res.ok) return `submit-http-${res.status}`;

  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let status = "";
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    const rows = d1(`SELECT status FROM posts WHERE id = '${post.id}'`) as Array<{
      status: string;
    }>;
    status = rows[0]?.status ?? "";
    if (status === "ready" || status === "failed") break;
  }
  if (status !== "ready") return `ingest-${status || "timeout"}`;

  if (post.status === "hidden" && post.hidden_at !== null) {
    d1(`UPDATE posts SET status = 'hidden', hidden_at = ${post.hidden_at} WHERE id = '${post.id}'`);
    return "refetched-kept-hidden";
  }
  return "refetched";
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
  for (const post of targets) {
    let outcome: string;
    try {
      outcome = await refetch(post, dryRun);
    } catch (err) {
      outcome = `error: ${err instanceof Error ? err.message : String(err)}`;
    }
    console.log(`${post.id}  ${outcome}  (${post.source_url})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

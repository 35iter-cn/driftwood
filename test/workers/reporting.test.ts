import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import server, { type Env } from "../../src/server/index";
import { acceptReport } from "../../src/server/services/reporting";

const workerEnv = env as unknown as Env;

await applyD1Migrations(workerEnv.DB, [
  {
    name: "0001_init",
    queries: [
      `
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  source_url TEXT NOT NULL,
  canonical_url TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL CHECK (platform IN ('twitter','youtube','generic')),
  author_name TEXT,
  author_handle TEXT,
  text TEXT,
  published_at INTEGER,
  ingested_at INTEGER NOT NULL,
  hidden_at INTEGER,
  status TEXT NOT NULL CHECK (status IN ('pending','ready','failed','hidden')),
  fail_reason TEXT,
  report_count INTEGER NOT NULL DEFAULT 0,
  media_skipped INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_posts_feed ON posts(status, ingested_at DESC);
ALTER TABLE posts ADD COLUMN video_degraded INTEGER NOT NULL DEFAULT 0;
CREATE TABLE media (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('image','video','poster')),
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  position INTEGER NOT NULL,
  UNIQUE(post_id, position)
);
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  reporter_hash TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('copyright','inappropriate','broken','duplicate','other')),
  note TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(post_id, reporter_hash)
);
CREATE TABLE rate_limits (
  scope TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (scope, window_start)
);
`,
    ],
  },
]);

const alwaysPass = async () => true;

async function seedReady(id: string): Promise<void> {
  await workerEnv.DB.prepare(
    "INSERT INTO posts (id, source_url, canonical_url, platform, status, ingested_at) VALUES (?, ?, ?, 'generic', 'ready', ?)",
  )
    .bind(id, `https://example.com/${id}`, `https://example.com/${id}`, Date.now())
    .run();
}

describe("reporting", () => {
  it("counts distinct reporters once and hides at threshold via cron", async () => {
    const id = "REP1";
    await seedReady(id);

    const first = await acceptReport(workerEnv, id, { reason: "copyright" }, "1.1.1.1", {
      verify: alwaysPass,
    });
    expect(first).toEqual({ kind: "recorded", reportCount: 1 });

    const dupe = await acceptReport(workerEnv, id, { reason: "inappropriate" }, "1.1.1.1", {
      verify: alwaysPass,
    });
    expect(dupe).toEqual({ kind: "duplicate", reportCount: 1 });

    const second = await acceptReport(workerEnv, id, { reason: "broken" }, "2.2.2.2", {
      verify: alwaysPass,
    });
    expect(second).toEqual({ kind: "recorded", reportCount: 2 });

    await server.scheduled({} as ScheduledController, workerEnv);

    const row = await workerEnv.DB.prepare(
      "SELECT status, hidden_at, report_count FROM posts WHERE id = ?",
    )
      .bind(id)
      .first<{ status: string; hidden_at: number | null; report_count: number }>();
    expect(row?.status).toBe("hidden");
    expect(row?.hidden_at).not.toBeNull();

    const feed = await server.fetch(
      new Request("http://localhost/api/posts?limit=5"),
      workerEnv,
      {} as unknown as ExecutionContext,
    );
    const page = (await feed.json()) as { posts: Array<{ id: string }> };
    expect(page.posts.map((p) => p.id)).not.toContain(id);

    const detail = await server.fetch(
      new Request(`http://localhost/api/posts/${id}`),
      workerEnv,
      {} as unknown as ExecutionContext,
    );
    expect(detail.status).toBe(200);
    const view = (await detail.json()) as { status: string };
    expect(view.status).toBe("hidden");
  });

  it("rejects reports for missing posts", async () => {
    const result = await acceptReport(workerEnv, "NOPE", { reason: "other" }, "3.3.3.3", {
      verify: alwaysPass,
    });
    expect(result).toEqual({ kind: "rejected", code: "not_found" });
  });
});

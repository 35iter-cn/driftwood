import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { ulid } from "ulid";
import { describe, expect, it, vi } from "vitest";
import server, { type Env, type IngestMessage } from "../../src/server/index";
import { AdapterError } from "../../src/server/platforms/index";
import { submitLink } from "../../src/server/services/ingest";
import { processIngestMessage } from "../../src/server/services/process-ingest";
import { DEGRADED_SUBMIT_LIMIT_PER_HOUR, MAX_HLS_CONTINUATIONS } from "../../src/shared/api";

// pool-workers env typing differs from declared Env; server only touches listed keys.
const workerEnv = env as unknown as Env;

// Keep in sync with migrations/0001_init.sql (the plugin's node-side reader
// cannot be imported inside the worker isolate).
const INIT_DDL = `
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
  kind TEXT NOT NULL CHECK (kind IN ('image','video','poster','hls')),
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
`;

await applyD1Migrations(workerEnv.DB, [{ name: "0001_init", queries: [INIT_DDL] }]);

// routes under test never read the execution context.
const noopCtx = {} as unknown as ExecutionContext;

const PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function callApi(path: string, init?: RequestInit): Promise<Response> {
  return server.fetch(new Request(`http://localhost${path}`, init), workerEnv, noopCtx);
}

async function seedPost(input: {
  id: string;
  canonical: string;
  status: "pending" | "ready" | "failed";
  sourceUrl?: string;
}): Promise<void> {
  await workerEnv.DB.prepare(
    "INSERT INTO posts (id, source_url, canonical_url, platform, status, ingested_at) VALUES (?, ?, ?, 'generic', ?, ?)",
  )
    .bind(
      input.id,
      input.sourceUrl ?? `https://example.com/${input.id}`,
      input.canonical,
      input.status,
      Date.now(),
    )
    .run();
}

async function postStatus(id: string): Promise<string | null> {
  const row = await workerEnv.DB.prepare("SELECT status FROM posts WHERE id = ?")
    .bind(id)
    .first<{ status: string }>();
  return row?.status ?? null;
}

describe("POST /api/links", () => {
  it("rejects non-url payloads", async () => {
    const res = await callApi("/api/links", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "definitely not a url" }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_url" });
  });

  it("returns the existing entry for duplicate canonical submissions", async () => {
    await seedPost({ id: "SEED1", canonical: "https://x.com/i/status/1", status: "ready" });
    const res = await callApi("/api/links", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "9.9.9.9" },
      body: JSON.stringify({ url: "https://twitter.com/someone/status/1?s=20&utm_source=test" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: number; already: boolean; post: { id: string } };
    expect(body.already).toBe(true);
    expect(body.post.id).toBe("SEED1");
  });

  it("resets failed entries to pending and requeues on resubmission", async () => {
    await seedPost({ id: "SEED2", canonical: "https://example.com/reset", status: "failed" });
    const res = await callApi("/api/links", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "9.9.9.8" },
      body: JSON.stringify({ url: "https://example.com/reset?utm_source=x" }),
    });
    expect(res.status).toBe(200);
    expect(await postStatus("SEED2")).toBe("pending");
  });
});

describe("submitLink service", () => {
  it("enforces the hourly submit rate limit", async () => {
    const ip = "7.7.7.7";
    const windowStart = Math.floor(Date.now() / 3_600_000) * 3_600_000;
    await workerEnv.DB.prepare(
      "INSERT INTO rate_limits (scope, window_start, count) VALUES (?, ?, 10)",
    )
      .bind(`submit:${ip}`, windowStart)
      .run();
    const result = await submitLink(
      workerEnv,
      { url: "https://example.com/rl", turnstileToken: "t" },
      ip,
      {
        verify: async () => true,
      },
    );
    expect(result.kind).toBe("rejected");
    if (result.kind === "rejected") {
      expect(result.code).toBe("rate_limited");
      expect(result.retryAfterSeconds).toBeGreaterThan(0);
    }
  });
});

describe("degraded turnstile lane", () => {
  it("accepts missing tokens under a tighter limit and still rejects bad ones", async () => {
    const ip = "6.6.6.6";
    const windowStart = Math.floor(Date.now() / 3_600_000) * 3_600_000;
    await workerEnv.DB.prepare(
      "INSERT INTO rate_limits (scope, window_start, count) VALUES (?, ?, ?)",
    )
      .bind(`submit:${ip}`, windowStart, DEGRADED_SUBMIT_LIMIT_PER_HOUR - 1)
      .run();
    const lastSlot = await submitLink(workerEnv, { url: "https://example.com/degraded" }, ip, {
      verify: async () => false,
    });
    expect(lastSlot.kind).toBe("accepted");

    const overLimit = await submitLink(workerEnv, { url: "https://example.com/over" }, ip, {
      verify: async () => false,
    });
    expect(overLimit.kind).toBe("rejected");
    if (overLimit.kind === "rejected") expect(overLimit.code).toBe("rate_limited");

    const badToken = await submitLink(
      workerEnv,
      { url: "https://example.com/bad-token", turnstileToken: "forged" },
      ip,
      { verify: async () => false },
    );
    expect(badToken.kind).toBe("rejected");
    if (badToken.kind === "rejected") expect(badToken.code).toBe("turnstile_failed");
  });
});

describe("processIngestMessage", () => {
  it("archives media to R2 and marks the post ready", async () => {
    const id = ulid();
    await seedPost({ id, canonical: `https://x.com/i/status/${id}`, status: "pending" });
    await processIngestMessage({ body: { postId: id } satisfies IngestMessage }, workerEnv, {
      resolve: async () => ({
        authorName: "Archive Bot",
        authorHandle: "archivebot",
        text: "hello archive",
        publishedAt: 1_700_000_000_000,
        media: [{ kind: "image", url: PNG_DATA_URL }],
      }),
    });

    const res = await callApi(`/api/posts/${id}`);
    expect(res.status).toBe(200);
    const view = (await res.json()) as {
      status: string;
      authorName?: string;
      media: Array<{ url: string; contentType: string }>;
    };
    expect(view.status).toBe("ready");
    expect(view.authorName).toBe("Archive Bot");
    expect(view.media).toHaveLength(1);
    expect(view.media[0].contentType).toBe("image/png");

    const mediaRes = await callApi(view.media[0].url);
    expect(mediaRes.status).toBe(200);
    const bytes = await mediaRes.arrayBuffer();
    expect(bytes.byteLength).toBeGreaterThan(0);

    const head = await workerEnv.MEDIA.head(`posts/${id}/0.png`);
    expect(head).not.toBeNull();
  });

  it("marks not_found terminals failed without retrying", async () => {
    const id = ulid();
    await seedPost({ id, canonical: `https://x.com/i/status/dead-${id}`, status: "pending" });
    await processIngestMessage({ body: { postId: id } }, workerEnv, {
      resolve: async () => {
        throw new AdapterError("not_found");
      },
    });
    expect(await postStatus(id)).toBe("failed");
  });
});

const FIXTURE_ORIGIN = "https://video.twimg.com";

function ladderFixture(): {
  masterUrl: string;
  topMp4Url: string;
  fetchImpl: (url: string) => Promise<Response>;
  segmentPath: string;
} {
  const masterUrl = `${FIXTURE_ORIGIN}/amplify_video/VX/pl/master.m3u8?tag=29`;
  const files = new Map<string, Uint8Array | string>();
  const mediaPlaylist = (kind: "vid" | "aud", tag: string): string =>
    [
      "#EXTM3U",
      "#EXT-X-VERSION:6",
      "#EXT-X-TARGETDURATION:3",
      "#EXT-X-PLAYLIST-TYPE:VOD",
      `#EXT-X-MAP:URI="/amplify_video/VX/${kind}/${tag}/init.mp4"`,
      "#EXTINF:3.000,",
      `/amplify_video/VX/${kind}/${tag}/seg0.m4s`,
      "#EXTINF:3.000,",
      `/amplify_video/VX/${kind}/${tag}/seg1.m4s`,
    ].join("\n");
  files.set(
    masterUrl,
    [
      "#EXTM3U",
      "#EXT-X-VERSION:6",
      '#EXT-X-MEDIA:NAME="Audio",TYPE=AUDIO,GROUP-ID="audio-a",AUTOSELECT=YES,URI="/amplify_video/VX/pl/mp4a/audio-a/low.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=223104,RESOLUTION=480x270,AUDIO="audio-a"',
      "/amplify_video/VX/pl/avc1/low/main.m3u8",
      '#EXT-X-MEDIA:NAME="Audio",TYPE=AUDIO,GROUP-ID="audio-b",AUTOSELECT=YES,URI="/amplify_video/VX/pl/mp4a/audio-b/high.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=1624441,RESOLUTION=1280x720,AUDIO="audio-b"',
      "/amplify_video/VX/pl/avc1/high/main.m3u8",
    ].join("\n"),
  );
  files.set(
    `${FIXTURE_ORIGIN}/amplify_video/VX/pl/avc1/low/main.m3u8`,
    mediaPlaylist("vid", "low"),
  );
  files.set(
    `${FIXTURE_ORIGIN}/amplify_video/VX/pl/avc1/high/main.m3u8`,
    mediaPlaylist("vid", "high"),
  );
  files.set(
    `${FIXTURE_ORIGIN}/amplify_video/VX/pl/mp4a/audio-a/low.m3u8`,
    mediaPlaylist("aud", "audio-a"),
  );
  files.set(
    `${FIXTURE_ORIGIN}/amplify_video/VX/pl/mp4a/audio-b/high.m3u8`,
    mediaPlaylist("aud", "audio-b"),
  );
  for (const kind of ["vid", "aud"] as const) {
    const tags = kind === "vid" ? ["low", "high"] : ["audio-a", "audio-b"];
    for (const tag of tags) {
      files.set(
        `${FIXTURE_ORIGIN}/amplify_video/VX/${kind}/${tag}/init.mp4`,
        new Uint8Array(48).fill(2),
      );
      files.set(
        `${FIXTURE_ORIGIN}/amplify_video/VX/${kind}/${tag}/seg0.m4s`,
        new Uint8Array(24).fill(3),
      );
      files.set(
        `${FIXTURE_ORIGIN}/amplify_video/VX/${kind}/${tag}/seg1.m4s`,
        new Uint8Array(24).fill(4),
      );
    }
  }
  const fetchImpl = async (url: string): Promise<Response> => {
    const file = files.get(url);
    if (file === undefined) return new Response(null, { status: 404 });
    if (typeof file === "string")
      return new Response(file, { headers: { "content-type": "application/vnd.apple.mpegurl" } });
    return new Response(file as unknown as BodyInit, {
      headers: { "content-type": "video/iso.segment" },
    });
  };
  return {
    masterUrl,
    topMp4Url: `${FIXTURE_ORIGIN}/amplify_video/VX/vid/avc1/high/top.mp4`,
    fetchImpl,
    segmentPath: `/api/hls/__ID__/amplify_video/VX/vid/high/seg0.m4s`,
  };
}

describe("processIngestMessage HLS ladder", () => {
  const capturingQueue = (sent: IngestMessage[]): Env =>
    ({
      ...workerEnv,
      INGEST_QUEUE: { send: async (message: IngestMessage) => void sent.push(message) },
    }) as unknown as Env;

  it("archives an X video as a rewritten ladder and serves master and segments back", async () => {
    const fixture = ladderFixture();
    vi.stubGlobal("fetch", fixture.fetchImpl);
    const id = ulid();
    await seedPost({ id, canonical: `https://x.com/i/status/hls-${id}`, status: "pending" });
    await processIngestMessage({ body: { postId: id } satisfies IngestMessage }, workerEnv, {
      resolve: async () => ({
        authorName: null,
        authorHandle: null,
        text: "hls post",
        publishedAt: null,
        media: [
          {
            kind: "video" as const,
            url: fixture.topMp4Url,
            width: 1280,
            height: 720,
            hls: { masterUrl: fixture.masterUrl, mp4Fallbacks: [{ url: fixture.topMp4Url }] },
          },
        ],
      }),
    });
    vi.unstubAllGlobals();

    const row = await workerEnv.DB.prepare(
      "SELECT kind, r2_key, content_type, byte_size, width, height FROM media WHERE post_id = ?",
    )
      .bind(id)
      .first<{
        kind: string;
        r2_key: string;
        content_type: string;
        byte_size: number;
        width: number | null;
        height: number | null;
      }>();
    expect(row?.kind).toBe("hls");
    expect(row?.r2_key).toBe(`posts/${id}/hls/master.m3u8`);
    expect(row?.content_type).toBe("application/vnd.apple.mpegurl");
    expect(row?.width).toBe(1280);

    const res = await callApi(`/api/media/${id}/0`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/vnd.apple.mpegurl");
    const masterText = await res.text();
    expect(masterText).toContain(`/api/hls/${id}/amplify_video/VX/pl/avc1/high/main.m3u8`);
    expect(masterText).not.toContain("video.twimg.com");

    const segPath = `/api/hls/${id}/amplify_video/VX/vid/high/seg0.m4s`;
    const segRes = await callApi(segPath);
    expect(segRes.status).toBe(200);
    expect(segRes.headers.get("content-type")).toBe("video/iso.segment");
    expect((await segRes.arrayBuffer()).byteLength).toBe(24);

    const ranged = await callApi(segPath, { headers: { range: "bytes=0-9" } });
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("content-range")).toBe("bytes 0-9/24");

    const subRes = await callApi(`/api/hls/${id}/amplify_video/VX/pl/avc1/high/main.m3u8`);
    expect(subRes.status).toBe(200);
    const subText = await subRes.text();
    expect(subText).toContain(`/api/hls/${id}/amplify_video/VX/vid/high/seg1.m4s`);
  });

  it("completes an over-budget ladder across continuation messages", async () => {
    const fixture = ladderFixture();
    vi.stubGlobal("fetch", fixture.fetchImpl);
    const id = ulid();
    await seedPost({ id, canonical: `https://x.com/i/status/resume-${id}`, status: "pending" });
    const resolve = async () => ({
      authorName: null,
      authorHandle: null,
      text: "resume post",
      publishedAt: null,
      media: [
        {
          kind: "video" as const,
          url: fixture.topMp4Url,
          width: 1280,
          height: 720,
          hls: { masterUrl: fixture.masterUrl, mp4Fallbacks: [{ url: fixture.topMp4Url }] },
        },
      ],
    });

    const sent: IngestMessage[] = [];
    await processIngestMessage(
      { body: { postId: id } satisfies IngestMessage },
      capturingQueue(sent),
      {
        resolve,
        externalBudget: 10,
      },
    );
    expect(await postStatus(id)).toBe("pending");
    const midRows = await workerEnv.DB.prepare("SELECT COUNT(*) AS n FROM media WHERE post_id = ?")
      .bind(id)
      .first<{ n: number }>();
    expect(midRows?.n).toBe(0);
    expect(sent).toHaveLength(1);

    await processIngestMessage({ body: sent[0] }, capturingQueue(sent), { resolve });
    expect(await postStatus(id)).toBe("ready");
    const row = await workerEnv.DB.prepare(
      "SELECT m.kind, p.video_degraded FROM media m JOIN posts p ON p.id = m.post_id WHERE m.post_id = ?",
    )
      .bind(id)
      .first<{ kind: string; video_degraded: number }>();
    expect(row?.kind).toBe("hls");
    expect(row?.video_degraded).toBe(0);
    const segHead = await workerEnv.MEDIA.head(
      `posts/${id}/hls/amplify_video/VX/vid/high/seg1.m4s`,
    );
    expect(segHead).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it("carries the remaining work so continuations skip the source resolve", async () => {
    const fixture = ladderFixture();
    vi.stubGlobal("fetch", fixture.fetchImpl);
    const id = ulid();
    await seedPost({
      id,
      canonical: `https://x.com/i/status/carry-${id}`,
      status: "pending",
      sourceUrl: "https://x.com/i/status/721384560000000303",
    });
    const sent: IngestMessage[] = [];
    let resolveCalls = 0;
    const resolve = async () => {
      resolveCalls += 1;
      return {
        authorName: null,
        authorHandle: null,
        text: "carry post",
        publishedAt: null,
        media: [
          {
            kind: "video" as const,
            url: fixture.topMp4Url,
            width: 1280,
            height: 720,
            hls: { masterUrl: fixture.masterUrl, mp4Fallbacks: [{ url: fixture.topMp4Url }] },
          },
        ],
      };
    };
    await processIngestMessage(
      { body: { postId: id } satisfies IngestMessage },
      capturingQueue(sent),
      {
        resolve,
        externalBudget: 10,
      },
    );
    expect(resolveCalls).toBe(1);
    expect(await postStatus(id)).toBe("pending");
    const continuation = sent[0];
    expect(continuation.carry?.items.length).toBeGreaterThan(0);

    await processIngestMessage({ body: continuation }, capturingQueue(sent), {
      resolve: async () => {
        throw new Error("resolve must not run on a continuation");
      },
    });
    expect(await postStatus(id)).toBe("ready");
    const row = await workerEnv.DB.prepare(
      "SELECT m.kind, p.video_degraded FROM media m JOIN posts p ON p.id = m.post_id WHERE m.post_id = ?",
    )
      .bind(id)
      .first<{ kind: string; video_degraded: number }>();
    expect(row?.kind).toBe("hls");
    expect(row?.video_degraded).toBe(0);
    vi.unstubAllGlobals();
  });

  it("falls back to a single file and marks videoDegraded after continuations exhaust", async () => {
    const fixture = ladderFixture();
    const mp4Bytes = new Uint8Array(512).fill(9);
    vi.stubGlobal("fetch", async (url: string) => {
      if (url === fixture.topMp4Url)
        return new Response(mp4Bytes, { headers: { "content-type": "video/mp4" } });
      if (url === fixture.masterUrl)
        return new Response("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n/pl/main.m3u8\n", {
          headers: { "content-type": "application/vnd.apple.mpegurl" },
        });
      return new Response(null, { status: 500 });
    });
    const id = ulid();
    await seedPost({ id, canonical: `https://x.com/i/status/fallback-${id}`, status: "pending" });
    const resolve = async () => ({
      authorName: null,
      authorHandle: null,
      text: "fallback post",
      publishedAt: null,
      media: [
        {
          kind: "video" as const,
          url: fixture.topMp4Url,
          width: 1280,
          height: 720,
          hls: { masterUrl: fixture.masterUrl, mp4Fallbacks: [{ url: fixture.topMp4Url }] },
        },
      ],
    });

    const sent: IngestMessage[] = [];
    let body: IngestMessage = { postId: id };
    let settled = false;
    for (let i = 0; i < MAX_HLS_CONTINUATIONS + 2 && !settled; i++) {
      await processIngestMessage({ body } satisfies { body: IngestMessage }, capturingQueue(sent), {
        resolve,
      });
      const status = await postStatus(id);
      settled = status === "ready" || status === "failed";
      if (!settled) body = sent.shift() as IngestMessage;
    }
    expect(settled).toBe(true);
    const row = await workerEnv.DB.prepare(
      "SELECT m.kind, p.video_degraded FROM media m JOIN posts p ON p.id = m.post_id WHERE m.post_id = ?",
    )
      .bind(id)
      .first<{ kind: string; video_degraded: number }>();
    expect(row?.kind).toBe("video");
    expect(row?.video_degraded).toBe(1);
    vi.unstubAllGlobals();
  }, 60_000);
});

describe("GET /api/media range delivery", () => {
  it("serves 206 for single ranges, 416 beyond the end, 200 without or across ranges", async () => {
    const id = ulid();
    await seedPost({ id, canonical: `https://example.com/range-${id}`, status: "ready" });
    const size = 4096;
    await workerEnv.MEDIA.put(`posts/${id}/0.bin`, new Uint8Array(size).fill(7));
    await workerEnv.DB.prepare(
      "INSERT INTO media (id, post_id, kind, r2_key, content_type, byte_size, position) VALUES (?, ?, 'video', ?, 'video/mp4', ?, 0)",
    )
      .bind(ulid(), id, `posts/${id}/0.bin`, size)
      .run();

    const closed = await callApi(`/api/media/${id}/0`, { headers: { range: "bytes=0-1023" } });
    expect(closed.status).toBe(206);
    expect(closed.headers.get("accept-ranges")).toBe("bytes");
    expect(closed.headers.get("content-range")).toBe(`bytes 0-1023/${size}`);
    expect((await closed.arrayBuffer()).byteLength).toBe(1024);

    const openEnded = await callApi(`/api/media/${id}/0`, { headers: { range: "bytes=1000-" } });
    expect(openEnded.status).toBe(206);
    expect(openEnded.headers.get("content-range")).toBe(`bytes 1000-${size - 1}/${size}`);
    expect((await openEnded.arrayBuffer()).byteLength).toBe(size - 1000);

    const suffix = await callApi(`/api/media/${id}/0`, { headers: { range: "bytes=-500" } });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get("content-range")).toBe(`bytes ${size - 500}-${size - 1}/${size}`);
    expect((await suffix.arrayBuffer()).byteLength).toBe(500);

    const beyond = await callApi(`/api/media/${id}/0`, { headers: { range: "bytes=999999-" } });
    expect(beyond.status).toBe(416);
    expect(beyond.headers.get("content-range")).toBe(`bytes */${size}`);

    const multi = await callApi(`/api/media/${id}/0`, { headers: { range: "bytes=0-1,2-3" } });
    expect(multi.status).toBe(200);
    expect((await multi.arrayBuffer()).byteLength).toBe(size);

    const whole = await callApi(`/api/media/${id}/0`);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect((await whole.arrayBuffer()).byteLength).toBe(size);
  });
});

describe("GET /api/posts feed", () => {
  it("pages ready posts newest first with a cursor", async () => {
    await workerEnv.DB.batch([
      workerEnv.DB.prepare("DELETE FROM media"),
      workerEnv.DB.prepare("DELETE FROM posts"),
    ]);
    const now = Date.now();
    for (let i = 0; i < 3; i++) {
      await workerEnv.DB.prepare(
        "INSERT INTO posts (id, source_url, canonical_url, platform, status, ingested_at) VALUES (?, ?, ?, 'generic', 'ready', ?)",
      )
        .bind(
          `FEED${i}`,
          `https://example.com/feed${i}`,
          `https://example.com/feed${i}`,
          now - i * 60_000,
        )
        .run();
    }
    const first = (await (await callApi("/api/posts?limit=2")).json()) as {
      posts: Array<{ id: string }>;
      nextCursor: string | null;
    };
    expect(first.posts).toHaveLength(2);
    expect(first.posts[0].id).toBe("FEED0");
    expect(first.nextCursor).not.toBeNull();

    const second = (await (
      await callApi(`/api/posts?limit=2&cursor=${encodeURIComponent(first.nextCursor ?? "")}`)
    ).json()) as {
      posts: Array<{ id: string }>;
      nextCursor: string | null;
    };
    expect(second.posts.map((p) => p.id)).toEqual(["FEED2"]);
    expect(second.nextCursor).toBeNull();
  });
});

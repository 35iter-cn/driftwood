import { describe, expect, it, vi } from "vitest";
import type { Env } from "../../src/server/env";
import {
  advanceHlsLadder,
  hlsContentType,
  parseMasterPlaylist,
  parseMediaPlaylist,
  rewritePlaylist,
} from "../../src/server/infra/hls";
import { twitterAdapter } from "../../src/server/platforms/twitter";
import { MAX_HLS_LADDER_BYTES } from "../../src/shared/api";

const ORIGIN = "https://video.twimg.com";
const MASTER_URL = `${ORIGIN}/amplify_video/V1/pl/master.m3u8?tag=29`;

interface FixtureOptions {
  renditions?: Array<{ name: string; bandwidth: number; audio: string }>;
  durationSec?: number;
  failSegmentAt?: string;
}

function buildFixtures(options: FixtureOptions = {}) {
  const renditions = options.renditions ?? [
    { name: "270", bandwidth: 2_000_000, audio: "audio-a" },
    { name: "360", bandwidth: 2_000_000, audio: "audio-b" },
    { name: "720", bandwidth: 2_000_000, audio: "audio-c" },
  ];
  const durationSec = options.durationSec ?? 30;
  const segmentCount = Math.max(1, Math.round(durationSec / 3));
  const files = new Map<string, Uint8Array | string>();

  const masterLines = ["#EXTM3U", "#EXT-X-VERSION:6", "#EXT-X-INDEPENDENT-SEGMENTS"];
  for (const r of renditions) {
    masterLines.push(
      `#EXT-X-MEDIA:NAME="Audio",TYPE=AUDIO,GROUP-ID="${r.audio}",AUTOSELECT=YES,URI="/amplify_video/V1/pl/mp4a/${r.audio}/${r.name}.m3u8"`,
    );
    masterLines.push(
      `#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=${r.bandwidth},BANDWIDTH=${r.bandwidth},RESOLUTION=960x540,CODECS="mp4a.40.2,avc1",AUDIO="${r.audio}"`,
    );
    masterLines.push(`/amplify_video/V1/pl/avc1/${r.name}/main.m3u8`);
  }
  files.set(MASTER_URL, masterLines.join("\n"));

  const mediaPlaylist = (kind: "vid" | "aud", tag: string): string => {
    const lines = [
      "#EXTM3U",
      "#EXT-X-VERSION:6",
      "#EXT-X-TARGETDURATION:3",
      "#EXT-X-PLAYLIST-TYPE:VOD",
      `#EXT-X-MAP:URI="/amplify_video/V1/${kind}/${tag}/init.mp4"`,
    ];
    for (let i = 0; i < segmentCount; i++) {
      lines.push("#EXTINF:3.000,");
      lines.push(`/amplify_video/V1/${kind}/${tag}/seg${i}.m4s`);
    }
    return lines.join("\n");
  };

  for (const r of renditions) {
    files.set(
      `${ORIGIN}/amplify_video/V1/pl/avc1/${r.name}/main.m3u8`,
      mediaPlaylist("vid", r.name),
    );
    files.set(
      `${ORIGIN}/amplify_video/V1/pl/mp4a/${r.audio}/${r.name}.m3u8`,
      mediaPlaylist("aud", r.audio),
    );
    for (const kind of ["vid", "aud"] as const) {
      const tag = kind === "vid" ? r.name : r.audio;
      files.set(`${ORIGIN}/amplify_video/V1/${kind}/${tag}/init.mp4`, new Uint8Array(64).fill(1));
      for (let i = 0; i < segmentCount; i++)
        files.set(`${ORIGIN}/amplify_video/V1/${kind}/${tag}/seg${i}.m4s`, new Uint8Array(32));
    }
  }

  const puts = new Map<string, { body: string; size: number; contentType?: string }>();
  const env = {
    MEDIA: {
      put: async (key: string, value: Blob, opts?: { httpMetadata?: { contentType?: string } }) => {
        puts.set(key, {
          body: await value.text(),
          size: value.size,
          contentType: opts?.httpMetadata?.contentType,
        });
      },
      list: async (query: { prefix?: string }) => {
        const prefix = query.prefix ?? "";
        const objects = [...puts.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, entry]) => ({ key, size: entry.size }));
        return { objects, truncated: false };
      },
    },
  } as unknown as Env;

  const fetchImpl = async (url: string): Promise<Response> => {
    if (options.failSegmentAt && url.endsWith(options.failSegmentAt))
      return new Response(null, { status: 500 });
    const file = files.get(url);
    if (file === undefined) return new Response(null, { status: 404 });
    if (typeof file === "string")
      return new Response(file, { headers: { "content-type": "application/vnd.apple.mpegurl" } });
    return new Response(file as unknown as BodyInit, {
      headers: { "content-type": "video/iso.segment" },
    });
  };

  return { env, puts, fetchImpl, segmentCount };
}

describe("parseMasterPlaylist / parseMediaPlaylist", () => {
  it("extracts renditions with bandwidth and audio group binding", () => {
    const text = [
      "#EXTM3U",
      '#EXT-X-MEDIA:NAME="Audio",TYPE=AUDIO,GROUP-ID="audio-a",URI="/pl/mp4a/a.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=658855,AUDIO="audio-a"',
      "/pl/avc1/360/main.m3u8",
    ].join("\n");
    const { renditions, audioGroups } = parseMasterPlaylist(text, `${ORIGIN}/master.m3u8`);
    expect(renditions).toEqual([
      {
        playlistUrl: `${ORIGIN}/pl/avc1/360/main.m3u8`,
        bandwidth: 658855,
        audioGroupId: "audio-a",
      },
    ]);
    expect(audioGroups.get("audio-a")).toBe(`${ORIGIN}/pl/mp4a/a.m3u8`);
  });

  it("collects map, segments and summed duration from a media playlist", () => {
    const text = [
      "#EXTM3U",
      '#EXT-X-MAP:URI="/init.mp4"',
      "#EXTINF:3.000,",
      "/seg0.m4s",
      "#EXTINF:2.500,",
      "/seg1.m4s",
    ].join("\n");
    const parsed = parseMediaPlaylist(text, `${ORIGIN}/pl/main.m3u8`);
    expect(parsed.mapUrl).toBe(`${ORIGIN}/init.mp4`);
    expect(parsed.segmentUrls).toEqual([`${ORIGIN}/seg0.m4s`, `${ORIGIN}/seg1.m4s`]);
    expect(parsed.durationSec).toBeCloseTo(5.5);
  });
});

describe("rewritePlaylist", () => {
  it("rewrites attribute and bare-line URIs to the post's served namespace", () => {
    const text = [
      '#EXT-X-MEDIA:NAME="Audio",TYPE=AUDIO,GROUP-ID="g",URI="/amplify_video/V1/pl/mp4a/a.m3u8"',
      "#EXT-X-STREAM-INF:BANDWIDTH=1",
      "/amplify_video/V1/pl/avc1/270/main.m3u8",
    ].join("\n");
    const out = rewritePlaylist(text, MASTER_URL, "POST1");
    expect(out).toContain('URI="/api/hls/POST1/amplify_video/V1/pl/mp4a/a.m3u8"');
    expect(out).toContain("/api/hls/POST1/amplify_video/V1/pl/avc1/270/main.m3u8");
    expect(out).not.toContain("video.twimg.com");
  });
});

describe("advanceHlsLadder", () => {
  it("stores every rendition, audio track and the rewritten master under the post", async () => {
    const { env, puts, fetchImpl } = buildFixtures();
    const advanced = await advanceHlsLadder(
      env,
      "POST1",
      { masterUrl: MASTER_URL },
      1000,
      fetchImpl,
    );
    expect(advanced.outcome).toBe("done");
    expect(advanced.result?.r2Key).toBe("posts/POST1/hls/master.m3u8");
    expect(advanced.result?.contentType).toBe("application/vnd.apple.mpegurl");
    expect((advanced.result?.byteSize ?? 0) > 0).toBe(true);

    const master = puts.get("posts/POST1/hls/master.m3u8");
    expect(master?.body).toContain("/api/hls/POST1/amplify_video/V1/pl/avc1/270/main.m3u8");
    expect(master?.body).toContain(
      'URI="/api/hls/POST1/amplify_video/V1/pl/mp4a/audio-a/270.m3u8"',
    );
    expect(master?.body).not.toContain("video.twimg.com");

    for (const name of ["270", "360", "720"]) {
      expect(puts.has(`posts/POST1/hls/amplify_video/V1/vid/${name}/seg0.m4s`)).toBe(true);
      expect(puts.has(`posts/POST1/hls/amplify_video/V1/vid/${name}/init.mp4`)).toBe(true);
    }
    expect(puts.has("posts/POST1/hls/amplify_video/V1/aud/audio-b/seg0.m4s")).toBe(true);
    const sub = puts.get("posts/POST1/hls/amplify_video/V1/pl/avc1/360/main.m3u8");
    expect(sub?.body).toContain("/api/hls/POST1/amplify_video/V1/vid/360/seg0.m4s");
    expect(sub?.contentType).toBe("application/vnd.apple.mpegurl");
  });

  it("stops at the external budget and reports continuation needed", async () => {
    const { env, puts, fetchImpl } = buildFixtures();
    const advanced = await advanceHlsLadder(env, "POST5", { masterUrl: MASTER_URL }, 12, fetchImpl);
    expect(advanced.outcome).toBe("continue");
    expect(puts.has("posts/POST5/hls/master.m3u8")).toBe(false);
    expect([...puts.keys()].some((k) => k.includes(".m4s"))).toBe(true);
  });

  it("resumes from R2 state and completes on a later call", async () => {
    const { env, puts, fetchImpl } = buildFixtures();
    const first = await advanceHlsLadder(env, "POST6", { masterUrl: MASTER_URL }, 8, fetchImpl);
    expect(first.outcome).toBe("continue");
    const second = await advanceHlsLadder(env, "POST6", { masterUrl: MASTER_URL }, 1000, fetchImpl);
    expect(second.outcome).toBe("done");
    expect(puts.has("posts/POST6/hls/master.m3u8")).toBe(true);
  });

  it("drops renditions from the bottom until the ladder fits the budget", async () => {
    // 1+2+3 Mbps × 600s ≈ 75+150+225MB plus three audio estimates exceeds
    // 256MiB; dropping 270 then 360 leaves the 720p pair inside the cap.
    const { env, puts, fetchImpl } = buildFixtures({
      renditions: [
        { name: "270", bandwidth: 1_000_000, audio: "audio-a" },
        { name: "360", bandwidth: 2_000_000, audio: "audio-b" },
        { name: "720", bandwidth: 3_000_000, audio: "audio-c" },
      ],
      durationSec: 600,
    });
    const advanced = await advanceHlsLadder(
      env,
      "POST2",
      { masterUrl: MASTER_URL },
      1000,
      fetchImpl,
    );
    expect(advanced.outcome).toBe("done");
    expect(advanced.result?.byteSize ?? 0).toBeLessThanOrEqual(MAX_HLS_LADDER_BYTES);
    const keys = [...puts.keys()];
    expect(keys.some((k) => k.includes("/vid/720/seg0.m4s"))).toBe(true);
    expect(keys.some((k) => k.includes("/vid/360/seg0.m4s"))).toBe(false);
    expect(keys.some((k) => k.includes("/vid/270/seg0.m4s"))).toBe(false);
    expect(keys.some((k) => k.includes("/aud/audio-c/"))).toBe(true);
    expect(keys.some((k) => k.includes("/aud/audio-a/"))).toBe(false);
    const master = puts.get("posts/POST2/hls/master.m3u8");
    expect(master?.body).toContain("/api/hls/POST2/amplify_video/V1/pl/avc1/720/main.m3u8");
    expect(master?.body).not.toContain("/api/hls/POST2/amplify_video/V1/pl/avc1/270/");
  });

  it("reports impossible when even the smallest ladder overflows", async () => {
    const overflowing = buildFixtures({
      renditions: [{ name: "720", bandwidth: 20_000_000, audio: "audio-c" }],
      durationSec: 600,
    });
    const advanced = await advanceHlsLadder(
      overflowing.env,
      "POST3",
      { masterUrl: MASTER_URL },
      1000,
      overflowing.fetchImpl,
    );
    expect(advanced.outcome).toBe("impossible");
  });

  it("asks for continuation when an object fails or the master is unreachable", async () => {
    const failing = buildFixtures({ failSegmentAt: "/vid/360/seg0.m4s" });
    const failedRun = await advanceHlsLadder(
      failing.env,
      "POST4",
      { masterUrl: MASTER_URL },
      1000,
      failing.fetchImpl,
    );
    expect(failedRun.outcome).toBe("continue");

    const deadMaster = buildFixtures();
    const unreachable = await advanceHlsLadder(
      deadMaster.env,
      "POST7",
      { masterUrl: "https://video.twimg.com/dead/master.m3u8" },
      1000,
      deadMaster.fetchImpl,
    );
    expect(unreachable.outcome).toBe("continue");
  });
});

describe("hlsContentType", () => {
  it("maps manifest, segment and init extensions", () => {
    expect(hlsContentType("a/master.m3u8")).toBe("application/vnd.apple.mpegurl");
    expect(hlsContentType("a/seg.m4s")).toBe("video/iso.segment");
    expect(hlsContentType("a/init.mp4")).toBe("video/mp4");
    expect(hlsContentType("a/weird.bin")).toBe("application/octet-stream");
  });
});

describe("twitter adapter HLS references", () => {
  const fxResponse = (body: unknown): Response =>
    new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

  it("emits an hls reference when formats include a master playlist", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        fxResponse({
          tweet: {
            text: "hi",
            media: {
              videos: [
                {
                  url: `${ORIGIN}/amplify_video/V9/vid/avc1/1280x720/top.mp4`,
                  thumbnail_url: "https://pbs.twimg.com/thumb.jpg",
                  width: 1280,
                  height: 720,
                  formats: [
                    { url: `${MASTER_URL}`, container: "m3u8" },
                    { url: `${ORIGIN}/mid.mp4`, container: "mp4", bitrate: 832_000 },
                    { url: `${ORIGIN}/top.mp4`, container: "mp4", bitrate: 2_176_000 },
                  ],
                },
              ],
            },
          },
        }),
      ),
    );
    const resolved = await twitterAdapter.resolve(new URL("https://x.com/i/status/123"), {
      env: {} as Env,
    });
    vi.unstubAllGlobals();
    const video = resolved.media.find((m) => m.kind === "video");
    expect(video?.hls?.masterUrl).toBe(MASTER_URL);
    expect(video?.url).toBe(`${ORIGIN}/top.mp4`);
    expect(video?.hls?.mp4Fallbacks.map((f) => f.url)).toEqual([
      `${ORIGIN}/top.mp4`,
      `${ORIGIN}/mid.mp4`,
    ]);
    expect(resolved.media.some((m) => m.kind === "poster")).toBe(true);
  });

  it("keeps the legacy single-file shape when no m3u8 is offered", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        fxResponse({
          tweet: {
            media: {
              videos: [
                {
                  url: `${ORIGIN}/legacy.mp4`,
                  width: 640,
                  height: 360,
                  formats: [{ url: `${ORIGIN}/legacy.mp4`, container: "mp4", bitrate: 1 }],
                },
              ],
            },
          },
        }),
      ),
    );
    const resolved = await twitterAdapter.resolve(new URL("https://x.com/i/status/456"), {
      env: {} as Env,
    });
    vi.unstubAllGlobals();
    const video = resolved.media.find((m) => m.kind === "video");
    expect(video?.hls).toBeUndefined();
    expect(video?.url).toBe(`${ORIGIN}/legacy.mp4`);
  });
});

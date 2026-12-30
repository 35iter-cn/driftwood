const ACCOUNT = "80ba36383b0324eb70b338e185a7399d";
const DATABASE = "5dcf82df-960d-437e-8319-c82149842446";
const BUCKET = "driftwood-media";
const API = "https://api.cloudflare.com/client/v4";
const MAX_MEDIA_PER_POST = 8;
const MAX_HLS_LADDER_BYTES = 256 * 1024 * 1024;
const AUDIO_ESTIMATE_BPS = 200_000;
const USER_AGENT = "driftwood-refetch/1.0";

interface TargetPost {
  id: string;
  source_url: string;
  status: string;
  hidden_at: number | null;
}

interface FxFormat {
  url?: string;
  container?: string;
  bitrate?: number;
}

interface FxVideo {
  url?: string;
  thumbnail_url?: string;
  width?: number;
  height?: number;
  formats?: FxFormat[];
}

async function cf(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
      ...(init.headers ?? {}),
    },
  });
  return res;
}

async function d1(command: string): Promise<Array<Record<string, unknown>>> {
  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    try {
      const res = await cf(`/accounts/${ACCOUNT}/d1/database/${DATABASE}/query`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sql: command }),
      });
      const body = (await res.json()) as {
        success: boolean;
        result?: Array<{ results?: Array<Record<string, unknown>> }>;
      };
      if (!body.success) throw new Error(`d1 ${res.status}`);
      return body.result?.[0]?.results ?? [];
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(lastError || "d1 failed");
}

async function putObject(
  key: string,
  body: Uint8Array | string,
  contentType: string,
): Promise<number> {
  const path = key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const res = await cf(`/accounts/${ACCOUNT}/r2/buckets/${BUCKET}/objects/${path}`, {
    method: "PUT",
    headers: { "content-type": contentType },
    body: body as BodyInit,
  });
  if (!res.ok) throw new Error(`r2 put ${key} -> ${res.status}`);
  return typeof body === "string" ? new TextEncoder().encode(body).length : body.byteLength;
}

async function fetchBytes(url: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) continue;
      return {
        bytes: new Uint8Array(await res.arrayBuffer()),
        contentType: (res.headers.get("content-type") ?? "").split(";")[0].trim(),
      };
    } catch {}
  }
  throw new Error(`fetch ${url}`);
}

const ladderPath = (url: URL): string => url.pathname.replace(/^\//, "");

interface Rendition {
  playlistUrl: string;
  bandwidth: number;
  audioGroupId: string | null;
}

function parseMaster(
  text: string,
  base: string,
): { renditions: Rendition[]; audioGroups: Map<string, string> } {
  const lines = text.split("\n");
  const audioGroups = new Map<string, string>();
  const renditions: Rendition[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("#EXT-X-MEDIA:") && /TYPE=AUDIO/i.test(line)) {
      const group = /GROUP-ID="([^"]+)"/.exec(line)?.[1];
      const uri = /URI=(?:"([^"]+)"|'([^']+)')/.exec(line);
      if (group && uri) audioGroups.set(group, new URL(uri[1] ?? uri[2], base).toString());
      continue;
    }
    if (line.startsWith("#EXT-X-STREAM-INF")) {
      const bandwidth = Number(/BANDWIDTH=(\d+)/.exec(line)?.[1] ?? 0);
      const audioGroupId = /AUDIO="([^"]+)"/.exec(line)?.[1] ?? null;
      let j = i + 1;
      while (j < lines.length && (lines[j].trim() === "" || lines[j].trim().startsWith("#"))) j++;
      const uri = lines[j]?.trim();
      if (uri && j < lines.length) {
        renditions.push({ playlistUrl: new URL(uri, base).toString(), bandwidth, audioGroupId });
        i = j;
      }
    }
  }
  return { renditions, audioGroups };
}

function parsePlaylist(
  text: string,
  base: string,
): { mapUrl: string | null; segments: string[]; duration: number } {
  let mapUrl: string | null = null;
  const segments: string[] = [];
  let duration = 0;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("#EXT-X-MAP:")) {
      const uri = /URI=(?:"([^"]+)"|'([^']+)')/.exec(line);
      if (uri) mapUrl = new URL(uri[1] ?? uri[2], base).toString();
      continue;
    }
    if (line.startsWith("#EXTINF:")) {
      duration += Number(/#EXTINF:([\d.]+)/.exec(line)?.[1] ?? 0);
      continue;
    }
    if (!line || line.startsWith("#")) continue;
    segments.push(new URL(line, base).toString());
  }
  return { mapUrl, segments, duration };
}

function rewriteManifest(text: string, base: string, postId: string): string {
  return text
    .split("\n")
    .map((line) => {
      const attr = /URI=(?:"([^"]+)"|'([^']+)')/.exec(line);
      if (attr) {
        const value = attr[1] ?? attr[2];
        return line.replace(
          /URI=(?:"[^"]+"|'[^']+')/,
          `URI="/api/hls/${postId}/${ladderPath(new URL(value, base))}"`,
        );
      }
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return line;
      return `/api/hls/${postId}/${ladderPath(new URL(trimmed, base))}`;
    })
    .join("\n");
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

async function storeLadder(postId: string, masterUrl: string): Promise<number> {
  const masterRes = await fetch(masterUrl, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(25_000),
  });
  if (!masterRes.ok) throw new Error(`master ${masterRes.status}`);
  const masterText = await masterRes.text();
  const { renditions, audioGroups } = parseMaster(masterText, masterUrl);
  if (renditions.length === 0) throw new Error("no renditions");

  const playlistUrls = [
    ...new Set([...renditions.map((r) => r.playlistUrl), ...audioGroups.values()]),
  ];
  const texts = new Map<string, string>();
  for (const url of playlistUrls) {
    const res = await fetch(url, {
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`playlist ${url} ${res.status}`);
    texts.set(url, await res.text());
  }
  const parsed = new Map(playlistUrls.map((u) => [u, parsePlaylist(texts.get(u) as string, u)]));

  let kept = [...renditions].sort((a, b) => b.bandwidth - a.bandwidth);
  const estimate = (candidates: Rendition[]): number => {
    let total = 0;
    for (const r of candidates)
      total += (r.bandwidth / 8) * (parsed.get(r.playlistUrl)?.duration ?? 0);
    for (const group of new Set(
      candidates.map((r) => r.audioGroupId).filter((g): g is string => g !== null),
    )) {
      total += (AUDIO_ESTIMATE_BPS / 8) * (parsed.get(audioGroups.get(group) ?? "")?.duration ?? 0);
    }
    return total;
  };
  while (kept.length > 1 && estimate(kept) > MAX_HLS_LADDER_BYTES) kept = kept.slice(0, -1);
  if (estimate(kept) > MAX_HLS_LADDER_BYTES) throw new Error("over budget");

  const usedAudio = new Set(kept.map((r) => r.audioGroupId).filter((g): g is string => g !== null));
  let bytes = 0;
  const storeSet = async (playlistUrl: string): Promise<void> => {
    const info = parsed.get(playlistUrl) as ReturnType<typeof parsePlaylist>;
    const jobs: Array<() => Promise<number>> = [];
    if (info.mapUrl) {
      const mapUrl = info.mapUrl;
      jobs.push(async () => {
        const fetched = await fetchBytes(mapUrl);
        return putObject(
          `posts/${postId}/hls/${ladderPath(new URL(mapUrl))}`,
          fetched.bytes,
          "video/mp4",
        );
      });
    }
    for (const segment of info.segments) {
      jobs.push(async () => {
        const fetched = await fetchBytes(segment);
        return putObject(
          `posts/${postId}/hls/${ladderPath(new URL(segment))}`,
          fetched.bytes,
          "video/iso.segment",
        );
      });
    }
    for (let i = 0; i < jobs.length; i += 6) {
      const results = await Promise.all(jobs.slice(i, i + 6).map((job) => job()));
      for (const size of results) bytes += size;
    }
    const rewritten = rewriteManifest(texts.get(playlistUrl) as string, playlistUrl, postId);
    bytes += await putObject(
      `posts/${postId}/hls/${ladderPath(new URL(playlistUrl))}`,
      rewritten,
      "application/vnd.apple.mpegurl",
    );
  };
  for (const rendition of kept) await storeSet(rendition.playlistUrl);
  for (const group of usedAudio) await storeSet(audioGroups.get(group) as string);

  const prunedLines: string[] = [];
  const masterLines = masterText.split("\n");
  for (let i = 0; i < masterLines.length; i++) {
    const line = masterLines[i].trim();
    if (line.startsWith("#EXT-X-MEDIA:") && /TYPE=AUDIO/i.test(line)) {
      const group = /GROUP-ID="([^"]+)"/.exec(line)?.[1];
      if (!group || !usedAudio.has(group)) continue;
    }
    if (line.startsWith("#EXT-X-STREAM-INF")) {
      let j = i + 1;
      while (
        j < masterLines.length &&
        (masterLines[j].trim() === "" || masterLines[j].trim().startsWith("#"))
      )
        j++;
      const uri = masterLines[j]?.trim();
      const resolved = uri ? new URL(uri, masterUrl).toString() : "";
      const keep = kept.some((r) => r.playlistUrl === resolved);
      if (!keep) {
        i = j;
        continue;
      }
      prunedLines.push(masterLines[i], masterLines[j]);
      i = j;
      continue;
    }
    prunedLines.push(masterLines[i]);
  }
  bytes += await putObject(
    `posts/${postId}/hls/master.m3u8`,
    rewriteManifest(prunedLines.join("\n"), masterUrl, postId),
    "application/vnd.apple.mpegurl",
  );
  return bytes;
}

async function refetch(post: TargetPost): Promise<string> {
  const idMatch =
    /(?:x|twitter|fxtwitter|vxtwitter)\.com\/(?:i\/status|[^/]+\/status(?:es)?)\/(\d+)/.exec(
      post.source_url,
    );
  const statusId = idMatch?.[1];
  if (!statusId) return "bad-url";
  const res = await fetch(`https://api.fxtwitter.com/status/${statusId}`, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) return `fxtwitter-${res.status}`;
  const tweet = ((await res.json()) as { tweet?: Record<string, unknown> }).tweet;
  if (!tweet) return "no-content";
  const media = (tweet.media ?? {}) as { photos?: Array<{ url?: string }>; videos?: FxVideo[] };
  const displayable: Array<Record<string, unknown>> = [];
  for (const photo of media.photos ?? [])
    if (photo.url) displayable.push({ kind: "image", url: photo.url });
  let hlsMaster: string | null = null;
  for (const video of media.videos ?? []) {
    const formats = video.formats ?? [];
    const master = formats.find((f) => f.container === "m3u8" && f.url)?.url ?? null;
    displayable.push({
      kind: "video",
      url: video.url,
      width: video.width,
      height: video.height,
      hlsMasterUrl: master,
      thumbnail: video.thumbnail_url,
    });
    if (master) hlsMaster = master;
  }
  const posters = (media.videos ?? [])
    .map((v) => v.thumbnail_url)
    .filter((u): u is string => Boolean(u));

  await d1(`DELETE FROM media WHERE post_id = '${post.id}'`);
  let position = 0;
  let bytesTotal = 0;
  for (const item of displayable.slice(0, MAX_MEDIA_PER_POST)) {
    if (item.kind === "video" && item.hlsMasterUrl) {
      bytesTotal += await storeLadder(post.id, item.hlsMasterUrl as string);
      await d1(
        `INSERT INTO media (id, post_id, kind, r2_key, content_type, byte_size, width, height, position) VALUES ('${crypto.randomUUID()}', '${post.id}', 'hls', 'posts/${post.id}/hls/master.m3u8', 'application/vnd.apple.mpegurl', ${bytesTotal}, ${item.width ?? "NULL"}, ${item.height ?? "NULL"}, ${position})`,
      );
    } else {
      const fetched = await fetchBytes(item.url as string);
      const ext = EXTENSIONS[fetched.contentType] ?? "bin";
      bytesTotal += await putObject(
        `posts/${post.id}/${position}.${ext}`,
        fetched.bytes,
        fetched.contentType || "application/octet-stream",
      );
      await d1(
        `INSERT INTO media (id, post_id, kind, r2_key, content_type, byte_size, width, height, position) VALUES ('${crypto.randomUUID()}', '${post.id}', '${item.kind}', 'posts/${post.id}/${position}.${ext}', '${fetched.contentType}', ${fetched.bytes.byteLength}, NULL, NULL, ${position})`,
      );
    }
    position += 1;
  }
  for (const thumbnail of posters.slice(0, MAX_MEDIA_PER_POST)) {
    const fetched = await fetchBytes(thumbnail);
    bytesTotal += await putObject(`posts/${post.id}/${position}.jpg`, fetched.bytes, "image/jpeg");
    await d1(
      `INSERT INTO media (id, post_id, kind, r2_key, content_type, byte_size, width, height, position) VALUES ('${crypto.randomUUID()}', '${post.id}', 'poster', 'posts/${post.id}/${position}.jpg', 'image/jpeg', ${fetched.bytes.byteLength}, NULL, NULL, ${position})`,
    );
    position += 1;
  }

  const author = (tweet.author ?? {}) as { name?: string; screen_name?: string };
  const text =
    typeof tweet.text === "string" ? tweet.text.slice(0, 65_536).replace(/'/g, "''") : "NULL";
  const publishedAt =
    typeof tweet.created_timestamp === "number" ? tweet.created_timestamp * 1000 : "NULL";
  const statusClause =
    post.status === "hidden" && post.hidden_at !== null
      ? `'hidden', hidden_at = ${post.hidden_at}`
      : `'ready'`;
  await d1(
    `UPDATE posts SET status = ${statusClause.split(",")[0]}, ${post.status === "hidden" && post.hidden_at !== null ? `hidden_at = ${post.hidden_at}, fail_reason = NULL` : "fail_reason = NULL"}, author_name = ${author.name ? `'${author.name.replace(/'/g, "''")}'` : "NULL"}, author_handle = ${author.screen_name ? `'${author.screen_name}'` : "NULL"}, text = ${text === "NULL" ? "NULL" : `'${text}'`}, published_at = ${publishedAt}, media_skipped = 0, video_degraded = 0 WHERE id = '${post.id}'`,
  );
  return post.status === "hidden" && post.hidden_at !== null
    ? "refetched-kept-hidden"
    : "refetched";
}

async function main(): Promise<void> {
  const targets = (await d1(
    `SELECT p.id, p.source_url, p.status, p.hidden_at FROM posts p
     WHERE p.platform = 'twitter'
       AND NOT EXISTS (SELECT 1 FROM media m2 WHERE m2.post_id = p.id AND m2.kind = 'hls')
       AND (EXISTS (SELECT 1 FROM media m WHERE m.post_id = p.id AND m.kind = 'video')
         OR p.video_degraded = 1
         OR p.status IN ('pending','failed'))`,
  )) as unknown as TargetPost[];
  console.log(`${targets.length} post(s) to refetch directly`);
  for (const post of targets) {
    try {
      console.log(`${post.id}  ${await refetch(post)}  (${post.source_url})`);
    } catch (err) {
      console.log(
        `${post.id}  error: ${err instanceof Error ? err.message : String(err)}  (${post.source_url})`,
      );
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

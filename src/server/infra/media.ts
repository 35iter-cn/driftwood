import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, OBJECT_FETCH_TIMEOUT_MS } from "../../shared/api";
import type { Env } from "../env";
import type { ResolvedMedia } from "../platforms/index";

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

export interface StoredMedia {
  kind: ResolvedMedia["kind"];
  r2Key: string;
  contentType: string;
  byteSize: number;
  position: number;
}

export type FetchLike = (url: string) => Promise<Response>;

export async function storeMedia(
  env: Env,
  postId: string,
  ref: ResolvedMedia,
  position: number,
  fetchImpl: FetchLike = (url) =>
    fetch(url, { signal: AbortSignal.timeout(OBJECT_FETCH_TIMEOUT_MS) }),
): Promise<StoredMedia | null> {
  const maxBytes = ref.kind === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  // One retry: a transient resolver hiccup must not silently drop media.
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2 && !res; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 300));
    try {
      const candidate = await fetchImpl(ref.url);
      if (candidate.ok && candidate.body) res = candidate;
    } catch {
      /* retry or give up below */
    }
  }
  if (!res?.body) return null;

  const contentType = (res.headers.get("content-type") ?? "").split(";")[0].trim();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }

  const extension = EXTENSIONS[contentType] ?? "bin";
  const r2Key = `posts/${postId}/${position}.${extension}`;
  // Uint8Array<ArrayBufferLike> is not assignable to BlobPart[] in TS 7 lib defs.
  const parts: BlobPart[] = chunks as unknown as BlobPart[];
  await env.MEDIA.put(r2Key, new Blob(parts), {
    httpMetadata: { contentType: contentType || "application/octet-stream" },
  });

  return { kind: ref.kind, r2Key, contentType, byteSize: size, position };
}

export interface RawByteRange {
  start?: number;
  end?: number;
  fromEnd?: number;
}

const RANGE_RE = /^bytes=(\d*)-(\d*)$/;

// Single-range only: absent, malformed, multi-range and zero-suffix headers
// all collapse to null, meaning "serve the whole object".
export function parseRange(header: string | undefined | null): RawByteRange | null {
  if (!header) return null;
  const match = RANGE_RE.exec(header.trim().toLowerCase());
  if (!match) return null;
  const [, first, second] = match;
  if (!first && !second) return null;
  if (first && second) {
    const start = Number(first);
    const end = Number(second);
    if (end < start) return null;
    return { start, end };
  }
  if (first) return { start: Number(first) };
  const length = Number(second);
  if (length === 0) return null;
  return { fromEnd: length };
}

export async function serveStoredMedia(
  env: Env,
  r2Key: string,
  contentType: string,
  rangeHeader: string | undefined,
): Promise<Response | null> {
  const baseHeaders: Record<string, string> = {
    "content-type": contentType,
    "cache-control": "public, max-age=31536000, immutable",
    etag: `"${r2Key}"`,
    "accept-ranges": "bytes",
  };
  const raw = parseRange(rangeHeader);
  if (!raw) {
    const object = await env.MEDIA.get(r2Key);
    if (!object?.body) return null;
    return new Response(object.body, { headers: baseHeaders });
  }
  const head = await env.MEDIA.head(r2Key);
  if (!head) return null;
  const size = head.size;
  let offset: number;
  let length: number;
  if (raw.fromEnd !== undefined) {
    length = Math.min(raw.fromEnd, size);
    offset = size - length;
  } else {
    const start = raw.start ?? 0;
    const end = Math.min(raw.end ?? size - 1, size - 1);
    offset = start;
    length = end - start + 1;
  }
  if (length <= 0 || offset >= size) {
    return new Response(null, {
      status: 416,
      headers: { ...baseHeaders, "content-range": `bytes */${size}` },
    });
  }
  const object = await env.MEDIA.get(r2Key, { range: { offset, length } });
  if (!object?.body) return null;
  return new Response(object.body, {
    status: 206,
    headers: {
      ...baseHeaders,
      "content-length": String(length),
      "content-range": `bytes ${offset}-${offset + length - 1}/${size}`,
    },
  });
}

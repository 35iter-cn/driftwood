import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from "../../shared/api";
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

export async function storeMedia(
  env: Env,
  postId: string,
  ref: ResolvedMedia,
  position: number,
): Promise<StoredMedia | null> {
  const maxBytes = ref.kind === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  let res: Response;
  try {
    res = await fetch(ref.url);
  } catch {
    return null;
  }
  if (!res.ok || !res.body) return null;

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

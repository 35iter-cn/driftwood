import { MAX_MEDIA_PER_POST } from "../../shared/api";
import type { Env, IngestMessage } from "../env";
import * as db from "../infra/db";
import { storeHlsLadder } from "../infra/hls";
import { storeMedia } from "../infra/media";
import { AdapterError, adapterFor, type ResolvedPost } from "../platforms/index";

export async function processIngestMessage(
  message: { body: IngestMessage },
  env: Env,
  opts: { resolve?: (sourceUrl: string) => Promise<ResolvedPost> } = {},
): Promise<void> {
  const postId = message.body.postId;
  const row = await db.findPostById(env, postId);
  if (row?.status !== "pending") return;

  let resolved: ResolvedPost;
  try {
    const url = new URL(row.source_url);
    resolved = opts.resolve
      ? await opts.resolve(row.source_url)
      : await adapterFor(url).resolve(url, { env });
  } catch (err) {
    if (err instanceof AdapterError && err.reason !== "resolver_unreachable") {
      await db.markFailed(env, postId, err.reason);
      return;
    }
    throw err;
  }

  // Posters accompany their video but do not count against the display cap.
  const displayable = resolved.media.filter((m) => m.kind !== "poster");
  const posters = resolved.media.filter((m) => m.kind === "poster");
  let skipped = 0;
  let hlsFallback = false;
  let nextPosition = 0;
  for (let i = 0; i < Math.min(displayable.length, MAX_MEDIA_PER_POST); i++) {
    const ref = displayable[i];
    if (ref.hls?.masterUrl) {
      const ladder = await storeHlsLadder(env, postId, ref.hls);
      if (ladder) {
        console.log("hls-stored", postId, ladder.r2Key, ladder.byteSize);
        await db.upsertMedia(env, {
          postId,
          kind: "hls",
          r2Key: ladder.r2Key,
          contentType: ladder.contentType,
          byteSize: ladder.byteSize,
          width: ref.width ?? null,
          height: ref.height ?? null,
          position: nextPosition,
        });
        nextPosition += 1;
        continue;
      }
      hlsFallback = true;
      console.log("hls-fallback-to-single", postId, nextPosition);
    }
    const stored = await storeMedia(env, postId, ref, nextPosition);
    if (!stored) {
      skipped += 1;
      nextPosition += 1;
      continue;
    }
    await db.upsertMedia(env, {
      postId,
      kind: stored.kind,
      r2Key: stored.r2Key,
      contentType: stored.contentType,
      byteSize: stored.byteSize,
      width: ref.width ?? null,
      height: ref.height ?? null,
      position: nextPosition,
    });
    nextPosition += 1;
  }
  for (const poster of posters.slice(0, MAX_MEDIA_PER_POST)) {
    const stored = await storeMedia(env, postId, poster, nextPosition);
    if (!stored) continue;
    await db.upsertMedia(env, {
      postId,
      kind: "poster",
      r2Key: stored.r2Key,
      contentType: stored.contentType,
      byteSize: stored.byteSize,
      position: nextPosition,
    });
    nextPosition += 1;
  }

  await db.markReady(env, postId, {
    authorName: resolved.authorName,
    authorHandle: resolved.authorHandle,
    text: resolved.text,
    publishedAt: resolved.publishedAt,
    mediaSkipped: skipped,
    videoDegraded: (resolved.videoDegraded ?? false) || hlsFallback,
  });
}

import { MAX_MEDIA_PER_POST } from "../../shared/api";
import type { Env, IngestMessage } from "../env";
import * as db from "../infra/db";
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

  let skipped = 0;
  for (let i = 0; i < Math.min(resolved.media.length, MAX_MEDIA_PER_POST); i++) {
    const stored = await storeMedia(env, postId, resolved.media[i], i);
    if (!stored) {
      skipped += 1;
      continue;
    }
    await db.upsertMedia(env, {
      postId,
      kind: stored.kind,
      r2Key: stored.r2Key,
      contentType: stored.contentType,
      byteSize: stored.byteSize,
      position: i,
    });
  }

  await db.markReady(env, postId, {
    authorName: resolved.authorName,
    authorHandle: resolved.authorHandle,
    text: resolved.text,
    publishedAt: resolved.publishedAt,
    mediaSkipped: skipped,
    videoDegraded: resolved.videoDegraded ?? false,
  });
}

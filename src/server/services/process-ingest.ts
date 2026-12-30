import {
  type CarryItem,
  type CarryPlaylistPlan,
  INGEST_EXTERNAL_SUBREQUEST_BUDGET,
  type IngestCarry,
  MAX_HLS_CONTINUATIONS,
  MAX_MEDIA_PER_POST,
} from "../../shared/api";
import type { Env, IngestMessage } from "../env";
import * as db from "../infra/db";
import { advanceHlsLadder } from "../infra/hls";
import { storeMedia } from "../infra/media";
import { AdapterError, adapterFor, type ResolvedPost } from "../platforms/index";

const CARRY_MAX_BYTES = 100_000;

export async function processIngestMessage(
  message: { body: IngestMessage },
  env: Env,
  opts: {
    resolve?: (sourceUrl: string) => Promise<ResolvedPost>;
    externalBudget?: number;
  } = {},
): Promise<void> {
  const postId = message.body.postId;
  const attempt = message.body.attempt ?? 0;
  const row = await db.findPostById(env, postId);
  if (row?.status !== "pending") return;

  let resolved: ResolvedPost;
  const carryPlans: CarryPlaylistPlan[] = message.body.carry?.plans ?? [];
  const carried = message.body.carry;
  if (carried) {
    resolved = {
      authorName: carried.authorName,
      authorHandle: carried.authorHandle,
      text: carried.text,
      publishedAt: carried.publishedAt,
      media: carried.items.map((item) =>
        item.kind === "poster"
          ? { kind: "poster", url: item.url }
          : {
              kind: "video",
              url: item.url,
              width: item.width ?? undefined,
              height: item.height ?? undefined,
              hls: item.hlsMasterUrl
                ? { masterUrl: item.hlsMasterUrl, mp4Fallbacks: [{ url: item.url }] }
                : undefined,
            },
      ),
    };
  } else {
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
  }

  // Posters accompany their video but do not count against the display cap.
  const displayable = resolved.media.filter((m) => m.kind !== "poster");
  const posters = resolved.media.filter((m) => m.kind === "poster");
  const displayCap = Math.min(displayable.length, MAX_MEDIA_PER_POST);
  const posterCap = Math.min(posters.length, MAX_MEDIA_PER_POST);
  let skipped = 0;
  let hlsFallback = false;
  let position = 0;
  let dIdx = 0;
  let pIdx = 0;
  const budget = opts.externalBudget ?? INGEST_EXTERNAL_SUBREQUEST_BUDGET;

  while (dIdx < displayCap || pIdx < posterCap) {
    if (dIdx < displayCap) {
      const ref = displayable[dIdx];
      if (ref.hls?.masterUrl) {
        const advanced = await advanceHlsLadder(
          env,
          postId,
          ref.hls,
          budget - 1,
          undefined,
          carryPlans.length > 0 ? carryPlans : undefined,
        );
        if (advanced.outcome === "done" && advanced.result) {
          console.log("hls-stored", postId, advanced.result.r2Key, advanced.result.byteSize);
          await db.upsertMedia(env, {
            postId,
            kind: "hls",
            r2Key: advanced.result.r2Key,
            contentType: advanced.result.contentType,
            byteSize: advanced.result.byteSize,
            width: ref.width ?? null,
            height: ref.height ?? null,
            position,
          });
          position += 1;
          dIdx += 1;
          continue;
        }
        hlsFallback = true;
        if (advanced.outcome === "continue") {
          for (const plan of advanced.carryPlans ?? []) {
            if (!carryPlans.some((existing) => existing.masterUrl === plan.masterUrl)) {
              carryPlans.push(plan);
            }
          }
          if (attempt + 1 < MAX_HLS_CONTINUATIONS) {
            const carry: IngestCarry = {
              items: [
                ...displayable.slice(dIdx, displayCap).map(
                  (item): CarryItem => ({
                    kind: "displayable",
                    url: item.url,
                    width: item.width ?? null,
                    height: item.height ?? null,
                    hlsMasterUrl: item.hls?.masterUrl ?? null,
                  }),
                ),
                ...posters
                  .slice(pIdx, posterCap)
                  .map((poster): CarryItem => ({ kind: "poster", url: poster.url })),
              ],
              authorName: resolved.authorName,
              authorHandle: resolved.authorHandle,
              text: resolved.text,
              publishedAt: resolved.publishedAt,
              plans: carryPlans,
            };
            if (JSON.stringify(carry).length > CARRY_MAX_BYTES) carry.plans = undefined;
            await env.INGEST_QUEUE.send({ postId, attempt: attempt + 1, carry });
            return;
          }
          console.log("hls-continuations-exhausted", postId, attempt);
        } else {
          console.log("hls-ladder-impossible", postId);
        }
      }
      const stored = await storeMedia(env, postId, ref, position);
      if (!stored) {
        skipped += 1;
      } else {
        await db.upsertMedia(env, {
          postId,
          kind: stored.kind,
          r2Key: stored.r2Key,
          contentType: stored.contentType,
          byteSize: stored.byteSize,
          width: ref.width ?? null,
          height: ref.height ?? null,
          position,
        });
      }
      position += 1;
      dIdx += 1;
      continue;
    }

    const stored = await storeMedia(env, postId, posters[pIdx], position);
    if (stored) {
      await db.upsertMedia(env, {
        postId,
        kind: "poster",
        r2Key: stored.r2Key,
        contentType: stored.contentType,
        byteSize: stored.byteSize,
        position,
      });
      position += 1;
    }
    pIdx += 1;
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

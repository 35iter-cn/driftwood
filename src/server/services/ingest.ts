import type { PostView } from "../../shared/api";
import {
  DEGRADED_SUBMIT_LIMIT_PER_HOUR,
  SUBMIT_LIMIT_PER_HOUR,
  SubmitRequestSchema,
} from "../../shared/api";
import type { Env } from "../env";
import * as db from "../infra/db";
import { hitRateLimit } from "../infra/ratelimit";
import { verifyTurnstile } from "../infra/turnstile";
import { adapterFor, type PlatformAdapter } from "../platforms/index";

export type SubmitResult =
  | { kind: "accepted"; id: string; post: PostView }
  | { kind: "existing"; post: PostView }
  | {
      kind: "rejected";
      code: "invalid_url" | "turnstile_failed" | "rate_limited";
      retryAfterSeconds?: number;
    };

type VerifyFn = (env: Env, token: string | null | undefined) => Promise<boolean>;

async function viewOf(env: Env, row: db.PostRow): Promise<PostView> {
  const media = await db.mediaRowsForPosts(env, [row.id]);
  return db.toPostView(row, media.get(row.id) ?? []);
}

export async function submitLink(
  env: Env,
  raw: unknown,
  ip: string,
  opts: { verify?: VerifyFn } = {},
): Promise<SubmitResult> {
  const parsedInput = SubmitRequestSchema.safeParse(raw);
  if (!parsedInput.success) return { kind: "rejected", code: "invalid_url" };
  const parsedUrl = parsedInput.data.url;

  let url: URL;
  try {
    url = new URL(parsedUrl);
  } catch {
    return { kind: "rejected", code: "invalid_url" };
  }

  let adapter: PlatformAdapter;
  try {
    adapter = adapterFor(url);
  } catch {
    return { kind: "rejected", code: "invalid_url" };
  }
  const canonical = adapter.canonical(url);

  const existing = await db.findByCanonical(env, canonical);
  if (existing) {
    if (existing.status === "failed") {
      await db.resetFailedToPending(env, existing.id);
      await env.INGEST_QUEUE.send({ postId: existing.id });
      const row = (await db.findPostById(env, existing.id)) as db.PostRow;
      return { kind: "existing", post: await viewOf(env, row) };
    }
    return { kind: "existing", post: await viewOf(env, existing) };
  }

  const token = parsedInput.data.turnstileToken ?? null;
  const verify = opts.verify ?? verifyTurnstile;
  // A present-but-rejected token means an active verifier said no: 403.
  // An absent token means the widget never ran (blocked embed, JS off):
  // accept on the degraded lane instead of locking everyone out.
  if (!(await verify(env, token)) && token) return { kind: "rejected", code: "turnstile_failed" };

  const limit = token ? SUBMIT_LIMIT_PER_HOUR : DEGRADED_SUBMIT_LIMIT_PER_HOUR;
  const rl = await hitRateLimit(env, `submit:${ip}`, limit);
  if (!rl.ok)
    return { kind: "rejected", code: "rate_limited", retryAfterSeconds: rl.retryAfterSeconds };

  console.log("submit-lane", token ? "normal" : "degraded");

  let id: string;
  try {
    id = await db.insertPost(env, {
      sourceUrl: parsedUrl,
      canonicalUrl: canonical,
      platform: adapter.platform,
    });
  } catch {
    const raced = await db.findByCanonical(env, canonical);
    if (!raced) return { kind: "rejected", code: "invalid_url" };
    return { kind: "existing", post: await viewOf(env, raced) };
  }

  await env.INGEST_QUEUE.send({ postId: id });
  const row = (await db.findPostById(env, id)) as db.PostRow;
  return { kind: "accepted", id, post: await viewOf(env, row) };
}

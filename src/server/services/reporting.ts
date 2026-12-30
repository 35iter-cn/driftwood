import { z } from "zod";
import { REPORT_LIMIT_PER_HOUR, ReportReasonSchema } from "../../shared/api";
import type { Env } from "../env";
import * as db from "../infra/db";
import { hitRateLimit } from "../infra/ratelimit";
import { verifyTurnstile } from "../infra/turnstile";

export const ReportBodySchema = z.object({
  reason: ReportReasonSchema,
  note: z.string().max(2000).nullish(),
  turnstileToken: z.string().max(4096).nullish(),
});

export type AcceptReportResult =
  | { kind: "recorded"; reportCount: number }
  | { kind: "duplicate"; reportCount: number }
  | {
      kind: "rejected";
      code: "not_found" | "invalid_report" | "turnstile_failed" | "rate_limited";
      retryAfterSeconds?: number;
    };

type VerifyFn = (env: Env, token: string | null | undefined) => Promise<boolean>;

export async function acceptReport(
  env: Env,
  postId: string,
  raw: unknown,
  ip: string,
  opts: { verify?: VerifyFn } = {},
): Promise<AcceptReportResult> {
  const post = await db.findPostById(env, postId);
  if (!post) return { kind: "rejected", code: "not_found" };

  const parsed = ReportBodySchema.safeParse(raw);
  if (!parsed.success) return { kind: "rejected", code: "invalid_report" };

  const verify = opts.verify ?? verifyTurnstile;
  // Same lane semantics as submissions: a present-but-rejected token means
  // an active verifier said no; an absent token (widget unavailable) passes
  // and stays bounded by the report rate limit.
  if (!(await verify(env, parsed.data.turnstileToken ?? null)) && parsed.data.turnstileToken) {
    return { kind: "rejected", code: "turnstile_failed" };
  }

  const rl = await hitRateLimit(env, `report:${ip}`, REPORT_LIMIT_PER_HOUR);
  if (!rl.ok)
    return { kind: "rejected", code: "rate_limited", retryAfterSeconds: rl.retryAfterSeconds };

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const reporterHash = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const inserted = await env.DB.prepare(
    "INSERT OR IGNORE INTO reports (post_id, reporter_hash, reason, note, created_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(postId, reporterHash, parsed.data.reason, parsed.data.note ?? null, Date.now())
    .run();

  if ((inserted.meta?.changes ?? 0) === 0) {
    return { kind: "duplicate", reportCount: post.report_count };
  }

  await env.DB.prepare("UPDATE posts SET report_count = report_count + 1 WHERE id = ?")
    .bind(postId)
    .run();
  // Immediate-hide rule: the first accepted report takes the post off the
  // timeline at once; no threshold sweep waits for a cron tick anymore.
  await env.DB.prepare(
    "UPDATE posts SET status = 'hidden', hidden_at = ? WHERE id = ? AND status = 'ready'",
  )
    .bind(Date.now(), postId)
    .run();

  return { kind: "recorded", reportCount: post.report_count + 1 };
}

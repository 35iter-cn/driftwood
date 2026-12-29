import type { Env } from "../env";

const HOUR_MS = 3_600_000;

export type RateLimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

export async function hitRateLimit(
  env: Env,
  scope: string,
  limit: number,
): Promise<RateLimitResult> {
  const windowStart = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (scope, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT(scope, window_start) DO UPDATE SET count = count + 1
     RETURNING count`,
  )
    .bind(scope, windowStart)
    .first<{ count: number }>();

  if (!row || row.count > limit) {
    return { ok: false, retryAfterSeconds: Math.ceil((windowStart + HOUR_MS - Date.now()) / 1000) };
  }
  return { ok: true };
}

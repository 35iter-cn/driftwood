import { z } from "zod";
import type { ErrorBody, FeedPage, PostView, ReportReason } from "../../shared/api";
import { FeedPageSchema, PostViewSchema } from "../../shared/api";

const SubmitOkSchema = z.union([
  z.object({ status: z.literal(202), id: z.string(), post: PostViewSchema }),
  z.object({ status: z.literal(200), post: PostViewSchema, already: z.boolean() }),
]);

export class ApiError extends Error {
  readonly code: string;
  readonly retryAfterSeconds?: number;

  constructor(body: ErrorBody) {
    super(body.error);
    this.code = body.error;
    this.retryAfterSeconds = body.retryAfterSeconds;
  }
}

async function request<T>(path: string, parse: (raw: unknown) => T): Promise<T> {
  const res = await fetch(path);
  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = ErrorBodySchemaSafe(raw);
    throw new ApiError(parsed ?? { error: "storage_error" });
  }
  return parse(raw);
}

function ErrorBodySchemaSafe(raw: unknown) {
  const schema = z
    .object({ error: z.string(), retryAfterSeconds: z.number().optional() })
    .safeParse(raw);
  return schema.success ? (schema.data as ErrorBody) : undefined;
}

export function submitLink(
  url: string,
  turnstileToken: string | null,
): Promise<z.infer<typeof SubmitOkSchema>> {
  return fetch("/api/links", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url, turnstileToken }),
  }).then(async (res) => {
    const raw = await res.json().catch(() => null);
    if (!res.ok) {
      const parsed = ErrorBodySchemaSafe(raw);
      throw new ApiError(parsed ?? { error: "storage_error" });
    }
    const parsed = SubmitOkSchema.safeParse(raw);
    if (!parsed.success) throw new ApiError({ error: "storage_error" });
    return parsed.data;
  });
}

export function fetchFeed(limit: number, cursor?: string): Promise<FeedPage> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  return request(`/api/posts?${params.toString()}`, (raw) => FeedPageSchema.parse(raw));
}

export function fetchPost(id: string): Promise<PostView> {
  return request(`/api/posts/${encodeURIComponent(id)}`, (raw) => PostViewSchema.parse(raw));
}

export function reportPost(
  id: string,
  reason: ReportReason,
  note: string | null,
  turnstileToken: string | null,
): Promise<{ ok: true; reportCount: number; already?: boolean }> {
  return fetch(`/api/posts/${encodeURIComponent(id)}/report`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reason, note, turnstileToken }),
  }).then(async (res) => {
    const raw = await res.json().catch(() => null);
    if (!res.ok) {
      const parsed = ErrorBodySchemaSafe(raw);
      throw new ApiError(parsed ?? { error: "storage_error" });
    }
    return raw as { ok: true; reportCount: number; already?: boolean };
  });
}

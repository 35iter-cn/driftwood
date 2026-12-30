import { z } from "zod";

export const SUBMIT_LIMIT_PER_HOUR = 10;
// When the client widget cannot produce a token (broken or blocked embed),
// submissions still land but on a tighter anonymous lane.
export const DEGRADED_SUBMIT_LIMIT_PER_HOUR = 3;
export const REPORT_LIMIT_PER_HOUR = 25;
export const MAX_MEDIA_PER_POST = 8;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 64 * 1024 * 1024;
// Total download budget for one X HLS ladder (all renditions + audio tracks).
export const MAX_HLS_LADDER_BYTES = 256 * 1024 * 1024;
// Free-plan Workers allow 50 external subrequests per invocation; leave head
// room for the resolve fetch and redirects.
export const INGEST_EXTERNAL_SUBREQUEST_BUDGET = 43;
// Self-enqueue cap for one incomplete HLS ladder before falling back to the
// single-file archive path.
export const MAX_HLS_CONTINUATIONS = 80;
// Per-object fetch timeout: one stalled connection must not hold the queue
// consumer's single concurrency slot until the wall-clock limit.
export const OBJECT_FETCH_TIMEOUT_MS = 25_000;

export interface CarryPlaylistPlan {
  masterUrl: string;
  keptPlaylistUrls: string[];
  audioGroupUris: string[];
  masterText: string;
  playlistTexts: Array<[string, string]>;
}

export interface CarryItem {
  kind: "displayable" | "poster";
  url: string;
  width?: number | null;
  height?: number | null;
  hlsMasterUrl?: string | null;
}

// Continuation messages carry the whole remaining work set so later hops never
// re-resolve the source platform (fxtwitter throttles bursty resolvers).
export interface IngestCarry {
  items: CarryItem[];
  authorName: string | null;
  authorHandle: string | null;
  text: string | null;
  publishedAt: number | null;
  plans?: CarryPlaylistPlan[];
}
export const TEXT_CAP_CHARS = 65_536;

export const PlatformSchema = z.enum(["twitter", "youtube", "generic"]);
export type Platform = z.infer<typeof PlatformSchema>;

export const PostStatusSchema = z.enum(["pending", "ready", "failed", "hidden"]);
export type PostStatus = z.infer<typeof PostStatusSchema>;

export const FailReasonSchema = z.enum([
  "not_found",
  "no_content",
  "storage_error",
  "resolver_unreachable",
]);
export type FailReason = z.infer<typeof FailReasonSchema>;

export const MediaKindSchema = z.enum(["image", "video", "poster", "hls"]);
export type MediaKind = z.infer<typeof MediaKindSchema>;

export const ReportReasonSchema = z.enum([
  "copyright",
  "inappropriate",
  "broken",
  "duplicate",
  "other",
]);
export type ReportReason = z.infer<typeof ReportReasonSchema>;

export const SubmitRequestSchema = z.object({
  url: z.string().min(1).max(2048),
  turnstileToken: z.string().max(4096).nullish(),
});
export type SubmitRequest = z.infer<typeof SubmitRequestSchema>;

export const MediaViewSchema = z.object({
  kind: MediaKindSchema,
  url: z.string(),
  contentType: z.string(),
  byteSize: z.number().int().nonnegative(),
  width: z.number().int().positive().nullish(),
  height: z.number().int().positive().nullish(),
});
export type MediaView = z.infer<typeof MediaViewSchema>;

export const PostViewSchema = z.object({
  id: z.string(),
  platform: PlatformSchema,
  status: PostStatusSchema,
  sourceUrl: z.string(),
  canonicalUrl: z.string(),
  authorName: z.string().nullish(),
  authorHandle: z.string().nullish(),
  text: z.string().nullish(),
  publishedAt: z.number().int().nullable(),
  ingestedAt: z.number().int(),
  hiddenAt: z.number().int().nullable(),
  failReason: FailReasonSchema.nullish(),
  media: z.array(MediaViewSchema),
  mediaSkipped: z.number().int().nonnegative(),
  videoDegraded: z.boolean(),
});
export type PostView = z.infer<typeof PostViewSchema>;

export const FeedQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().optional(),
});
export type FeedQuery = z.infer<typeof FeedQuerySchema>;

export const FeedPageSchema = z.object({
  posts: z.array(PostViewSchema),
  nextCursor: z.string().nullish(),
});
export type FeedPage = z.infer<typeof FeedPageSchema>;

export const ReportRequestSchema = z.object({
  reason: ReportReasonSchema,
  note: z.string().max(2000).nullish(),
  turnstileToken: z.string().max(4096).nullish(),
});
export type ReportRequest = z.infer<typeof ReportRequestSchema>;

export const ErrorBodySchema = z.object({
  error: z.enum([
    "invalid_url",
    "invalid_report",
    "turnstile_failed",
    "rate_limited",
    "not_found",
    "invalid_cursor",
    "storage_error",
  ]),
  retryAfterSeconds: z.number().int().positive().optional(),
});
export type ErrorBody = z.infer<typeof ErrorBodySchema>;

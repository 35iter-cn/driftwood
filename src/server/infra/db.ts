import { ulid } from "ulid";
import type {
  FailReason,
  MediaKind,
  MediaView,
  Platform,
  PostStatus,
  PostView,
} from "../../shared/api";
import type { Env } from "../env";

export interface PostRow {
  id: string;
  source_url: string;
  canonical_url: string;
  platform: Platform;
  author_name: string | null;
  author_handle: string | null;
  text: string | null;
  published_at: number | null;
  ingested_at: number;
  hidden_at: number | null;
  status: PostStatus;
  fail_reason: FailReason | null;
  report_count: number;
  media_skipped: number;
  video_degraded: number;
}

export interface MediaRow {
  id: string;
  post_id: string;
  kind: MediaKind;
  r2_key: string;
  content_type: string;
  byte_size: number;
  width: number | null;
  height: number | null;
  position: number;
}

export function toPostView(row: PostRow, mediaRows: MediaRow[]): PostView {
  const media: MediaView[] = mediaRows.map((m) => ({
    kind: m.kind,
    url: `/api/media/${row.id}/${m.position}`,
    contentType: m.content_type,
    byteSize: m.byte_size,
    width: m.width ?? undefined,
    height: m.height ?? undefined,
  }));
  return {
    id: row.id,
    platform: row.platform,
    status: row.status,
    sourceUrl: row.source_url,
    canonicalUrl: row.canonical_url,
    authorName: row.author_name ?? undefined,
    authorHandle: row.author_handle ?? undefined,
    text: row.text ?? undefined,
    publishedAt: row.published_at,
    ingestedAt: row.ingested_at,
    hiddenAt: row.hidden_at,
    failReason: row.fail_reason ?? undefined,
    media,
    mediaSkipped: row.media_skipped,
    videoDegraded: Boolean(row.video_degraded),
  };
}

export async function findPostById(env: Env, id: string): Promise<PostRow | null> {
  return env.DB.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first<PostRow>();
}

export async function findByCanonical(env: Env, canonical: string): Promise<PostRow | null> {
  return env.DB.prepare("SELECT * FROM posts WHERE canonical_url = ?")
    .bind(canonical)
    .first<PostRow>();
}

export async function insertPost(
  env: Env,
  input: { id?: string; sourceUrl: string; canonicalUrl: string; platform: Platform },
): Promise<string> {
  const id = input.id ?? ulid();
  await env.DB.prepare(
    "INSERT INTO posts (id, source_url, canonical_url, platform, status, ingested_at) VALUES (?, ?, ?, ?, 'pending', ?)",
  )
    .bind(id, input.sourceUrl, input.canonicalUrl, input.platform, Date.now())
    .run();
  return id;
}

export async function resetFailedToPending(env: Env, id: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE posts SET status = 'pending', fail_reason = NULL WHERE id = ? AND status = 'failed'",
    ).bind(id),
  ]);
}

export async function markReady(
  env: Env,
  id: string,
  patch: {
    authorName: string | null;
    authorHandle: string | null;
    text: string | null;
    publishedAt: number | null;
    mediaSkipped: number;
    videoDegraded: boolean;
  },
): Promise<void> {
  await env.DB.prepare(
    `UPDATE posts SET status = 'ready', author_name = ?, author_handle = ?, text = ?, published_at = ?, media_skipped = ?, video_degraded = ?
     WHERE id = ? AND status = 'pending'`,
  )
    .bind(
      patch.authorName,
      patch.authorHandle,
      patch.text,
      patch.publishedAt,
      patch.mediaSkipped,
      patch.videoDegraded ? 1 : 0,
      id,
    )
    .run();
}

export async function markFailed(env: Env, id: string, reason: FailReason): Promise<void> {
  await env.DB.prepare("UPDATE posts SET status = 'failed', fail_reason = ? WHERE id = ?")
    .bind(reason, id)
    .run();
}

export async function upsertMedia(
  env: Env,
  row: {
    postId: string;
    kind: MediaKind;
    r2Key: string;
    contentType: string;
    byteSize: number;
    width?: number | null;
    height?: number | null;
    position: number;
  },
): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO media (id, post_id, kind, r2_key, content_type, byte_size, width, height, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(post_id, position) DO UPDATE SET
         kind = excluded.kind, r2_key = excluded.r2_key, content_type = excluded.content_type, byte_size = excluded.byte_size,
         width = excluded.width, height = excluded.height`,
    ).bind(
      ulid(),
      row.postId,
      row.kind,
      row.r2Key,
      row.contentType,
      row.byteSize,
      row.width ?? null,
      row.height ?? null,
      row.position,
    ),
  ]);
}

export async function mediaRowsForPosts(env: Env, ids: string[]): Promise<Map<string, MediaRow[]>> {
  const out = new Map<string, MediaRow[]>();
  if (ids.length === 0) return out;
  const placeholders = ids.map(() => "?").join(",");
  const rows = await env.DB.prepare(
    `SELECT * FROM media WHERE post_id IN (${placeholders}) ORDER BY post_id, position ASC`,
  )
    .bind(...ids)
    .all<MediaRow>();
  for (const row of rows.results ?? []) {
    const list = out.get(row.post_id) ?? [];
    list.push(row);
    out.set(row.post_id, list);
  }
  return out;
}

export interface FeedResult {
  posts: PostView[];
  nextCursor: string | null;
}

export async function feedPage(env: Env, limit: number, cursor?: string): Promise<FeedResult> {
  let where = "status = 'ready'";
  const binds: unknown[] = [];
  if (cursor) {
    const parts = cursor.split("|");
    if (parts.length !== 2 || Number.isNaN(Number(parts[0]))) throw new Error("invalid_cursor");
    where += " AND (ingested_at < ? OR (ingested_at = ? AND id < ?))";
    binds.push(Number(parts[0]), Number(parts[0]), parts[1]);
  }
  binds.push(limit + 1);
  const rows = await env.DB.prepare(
    `SELECT * FROM posts WHERE ${where} ORDER BY ingested_at DESC, id DESC LIMIT ?`,
  )
    .bind(...binds)
    .all<PostRow>();
  const page = (rows.results ?? []).slice(0, limit);
  const hasNext = (rows.results ?? []).length > limit;
  const media = await mediaRowsForPosts(
    env,
    page.map((p) => p.id),
  );
  return {
    posts: page.map((p) => toPostView(p, media.get(p.id) ?? [])),
    nextCursor:
      hasNext && page.length > 0
        ? `${page[page.length - 1].ingested_at}|${page[page.length - 1].id}`
        : null,
  };
}

import { Hono } from "hono";
import { FeedQuerySchema } from "../../shared/api";
import type { Env } from "../env";
import * as db from "../infra/db";

export const postsRoute = new Hono<{ Bindings: Env }>();

postsRoute.get("/api/posts", async (c) => {
  const parsed = FeedQuerySchema.safeParse({
    limit: c.req.query("limit"),
    cursor: c.req.query("cursor"),
  });
  if (!parsed.success) return c.json({ error: "invalid_cursor" }, 400);
  try {
    const page = await db.feedPage(c.env, parsed.data.limit, parsed.data.cursor);
    return c.json(page);
  } catch {
    return c.json({ error: "invalid_cursor" }, 400);
  }
});

postsRoute.get("/api/posts/:id", async (c) => {
  const row = await db.findPostById(c.env, c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  const media = await db.mediaRowsForPosts(c.env, [row.id]);
  return c.json(db.toPostView(row, media.get(row.id) ?? []));
});

postsRoute.get("/api/media/:postId/:position", async (c) => {
  const position = Number(c.req.param("position"));
  if (!Number.isInteger(position) || position < 0) return c.json({ error: "not_found" }, 404);
  const rows = await c.env.DB.prepare("SELECT * FROM media WHERE post_id = ? AND position = ?")
    .bind(c.req.param("postId"), position)
    .first<db.MediaRow>();
  if (!rows) return c.json({ error: "no_row" }, 404);
  const object = await c.env.MEDIA.get(rows.r2_key);
  if (!object) return c.json({ error: "no_object", key: rows.r2_key }, 404);
  return new Response(object.body, {
    headers: {
      "content-type": rows.content_type,
      "cache-control": "public, max-age=31536000, immutable",
      etag: `"${rows.r2_key}"`,
    },
  });
});

import { Hono } from "hono";
import type { Env } from "../env";
import { submitLink } from "../services/ingest";

export const linksRoute = new Hono<{ Bindings: Env }>().post("/api/links", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid_url" }, 400);
  }
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  const result = await submitLink(c.env, body, ip);

  if (result.kind === "rejected") {
    if (result.code === "rate_limited") {
      return c.json({ error: "rate_limited", retryAfterSeconds: result.retryAfterSeconds }, 429, {
        "Retry-After": String(result.retryAfterSeconds ?? 60),
      });
    }
    return c.json({ error: result.code }, result.code === "turnstile_failed" ? 403 : 400);
  }
  if (result.kind === "existing") {
    return c.json({ status: 200, post: result.post, already: true }, 200);
  }
  return c.json({ status: 202, id: result.id, post: result.post }, 202);
});

import { Hono } from "hono";
import type { Env } from "../env";

export const configRoute = new Hono<{ Bindings: Env }>().get("/api/config", (c) =>
  c.json({ turnstileSitekey: c.env.TURNSTILE_SITEKEY ?? "" }),
);

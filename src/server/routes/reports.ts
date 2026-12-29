import { Hono } from "hono";
import type { Env } from "../env";
import { acceptReport } from "../services/reporting";

export const reportsRoute = new Hono<{ Bindings: Env }>().post(
  "/api/posts/:id/report",
  async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_report" }, 400);
    }

    const result = await acceptReport(
      c.env,
      c.req.param("id"),
      body,
      c.req.header("cf-connecting-ip") ?? "unknown",
    );

    switch (result.kind) {
      case "rejected": {
        if (result.code === "rate_limited") {
          return c.json(
            { error: "rate_limited", retryAfterSeconds: result.retryAfterSeconds },
            429,
            {
              "Retry-After": String(result.retryAfterSeconds),
            },
          );
        }
        const status =
          result.code === "turnstile_failed" ? 403 : result.code === "not_found" ? 404 : 400;
        return c.json({ error: result.code }, status);
      }
      case "duplicate":
        return c.json({ ok: true, already: true, reportCount: result.reportCount });
      default:
        return c.json({ ok: true, reportCount: result.reportCount });
    }
  },
);

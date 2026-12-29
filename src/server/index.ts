import { Hono } from "hono";
import type { Env, IngestMessage } from "./env";
import { markFailed } from "./infra/db";
import { linksRoute } from "./routes/links";
import { postsRoute } from "./routes/posts";
import { processIngestMessage } from "./services/process-ingest";

export type { Env, IngestMessage };

const MAX_DELIVERIES = 3;

const app = new Hono<{ Bindings: Env }>();
app.get("/api/health", (c) => c.json({ ok: true }));
app.route("/", linksRoute);
app.route("/", postsRoute);

const server = {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) return app.fetch(req, env, ctx);
    return env.ASSETS.fetch(req);
  },

  async queue(batch: MessageBatch<IngestMessage>, env: Env) {
    for (const message of batch.messages) {
      try {
        await processIngestMessage(message, env);
        message.ack();
      } catch {
        if (message.attempts >= MAX_DELIVERIES) {
          await markFailed(env, message.body.postId, "resolver_unreachable");
          message.ack();
        } else {
          message.retry();
        }
      }
    }
  },

  async scheduled(_controller: ScheduledController, _env: Env) {},
};

export default server;

import { Hono } from "hono";

export type IngestMessage = { postId: string };

export type Env = {
  DB: D1Database;
  MEDIA: R2Bucket;
  INGEST_QUEUE: Queue<IngestMessage>;
  ASSETS: Fetcher;
};

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) => c.json({ ok: true }));

const server = {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) return app.fetch(req, env, ctx);
    return env.ASSETS.fetch(req);
  },
  async queue(batch: MessageBatch<IngestMessage>, _env: Env) {
    for (const message of batch.messages) message.ack();
  },
  async scheduled(_controller: ScheduledController, _env: Env) {},
};

export default server;

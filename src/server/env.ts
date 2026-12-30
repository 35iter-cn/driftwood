import type { IngestCarry } from "../shared/api";

export type IngestMessage = { postId: string; attempt?: number; carry?: IngestCarry };

export type Env = {
  DB: D1Database;
  MEDIA: R2Bucket;
  INGEST_QUEUE: Queue<IngestMessage>;
  ASSETS: Fetcher;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SITEKEY?: string;
  RESOLVER_CONTAINER?: DurableObjectNamespace;
  RESOLVER_URL?: string;
  RESOLVER_TOKEN?: string;
};

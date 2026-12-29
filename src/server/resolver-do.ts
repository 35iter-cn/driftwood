import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

export class ResolverContainer extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    // workers-types does not declare ctx.container for DO-attached containers yet.
    const port = (
      this.ctx as { container?: { getTcpPort(p: number): Fetcher } }
    ).container?.getTcpPort(8080);
    if (!port) return new Response("resolver container not attached", { status: 503 });
    const forwarded = new Request(new URL(request.url), request);
    return port.fetch(forwarded);
  }
}

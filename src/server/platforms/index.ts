import type { MediaKind } from "../../shared/api";

export interface ResolvedMedia {
  kind: MediaKind;
  url: string;
}

export interface ResolvedPost {
  authorName: string | null;
  authorHandle: string | null;
  text: string | null;
  publishedAt: number | null;
  media: ResolvedMedia[];
}

export class AdapterError extends Error {
  readonly reason: "not_found" | "no_content" | "resolver_unreachable";

  constructor(reason: AdapterError["reason"], message?: string) {
    super(message ?? reason);
    this.reason = reason;
  }
}

export interface PlatformAdapter {
  platform: "twitter" | "youtube" | "generic";
  match(url: URL): boolean;
  canonical(url: URL): string;
  resolve(url: URL): Promise<ResolvedPost>;
}

import { genericAdapter } from "./generic";
import { twitterAdapter } from "./twitter";

export const registry: PlatformAdapter[] = [twitterAdapter, genericAdapter];

export function adapterFor(url: URL): PlatformAdapter {
  for (const adapter of registry) {
    if (adapter.match(url)) return adapter;
  }
  throw new AdapterError("not_found", "unmatched-url");
}

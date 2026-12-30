import { MAX_MEDIA_PER_POST, TEXT_CAP_CHARS } from "../../shared/api";
import { httpFetch } from "../infra/http";
import { AdapterError, type PlatformAdapter, type ResolvedPost } from "./index";
import { USER_AGENT } from "./user-agent";

const DROP_PARAMS = ["fbclid", "igshid", "si"];
const DROP_PREFIXES = ["utm_"];

function metaContent(html: string, key: string): string | null {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']*)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${key}["']`, "i"),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match?.[1]) return match[1];
  }
  return null;
}

export const genericAdapter: PlatformAdapter = {
  platform: "generic",

  match: (url) => url.protocol === "http:" || url.protocol === "https:",

  canonical(url) {
    const out = new URL(url.toString());
    out.protocol = "https:";
    out.hostname = out.hostname.replace(/^www\./, "").toLowerCase();
    out.hash = "";
    for (const name of [...out.searchParams.keys()]) {
      if (DROP_PARAMS.includes(name) || DROP_PREFIXES.some((p) => name.startsWith(p))) {
        out.searchParams.delete(name);
      }
    }
    let s = out.toString();
    if (s.endsWith("/") && !s.endsWith("://")) s = s.slice(0, -1);
    return s;
  },

  async resolve(url, _deps): Promise<ResolvedPost> {
    const res = await httpFetch(url.toString(), {
      headers: { accept: "text/html,application/xhtml+xml", "user-agent": USER_AGENT },
    });
    if (res.status === 404) throw new AdapterError("not_found");
    if (!res.ok) throw new AdapterError("resolver_unreachable", `fetch ${res.status}`);
    const html = (await res.text()).slice(0, 512_000);

    const title =
      metaContent(html, "og:title") ?? /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? null;
    const description = metaContent(html, "og:description") ?? metaContent(html, "description");
    const image = metaContent(html, "og:image");
    const publishedRaw =
      metaContent(html, "article:published_time") ?? metaContent(html, "og:updated_time");
    const publishedAt = publishedRaw
      ? Date.parse(publishedRaw)
      : Number.isNaN(Date.parse(publishedRaw ?? ""))
        ? null
        : Date.parse(publishedRaw as string);

    if (!title && !description) throw new AdapterError("no_content");

    return {
      authorName: metaContent(html, "og:site_name"),
      authorHandle: null,
      text: (description ?? title ?? "").slice(0, TEXT_CAP_CHARS),
      publishedAt: publishedAt !== null && !Number.isNaN(publishedAt) ? publishedAt : null,
      media: image && MAX_MEDIA_PER_POST > 0 ? [{ kind: "image", url: image }] : [],
    };
  },
};

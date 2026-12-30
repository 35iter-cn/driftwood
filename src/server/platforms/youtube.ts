import { z } from "zod";
import { MAX_VIDEO_BYTES } from "../../shared/api";
import type { Env } from "../env";
import { httpFetch } from "../infra/http";
import { AdapterError, type PlatformAdapter, type ResolvedPost } from "./index";
import { USER_AGENT } from "./user-agent";

const ID_RES = [
  /^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=([\w-]{11})/,
  /^https?:\/\/youtu\.be\/([\w-]{11})/,
  /^https?:\/\/(?:www\.|m\.)?youtube\.com\/(?:shorts|live|embed)\/([\w-]{11})/,
];

const ResolverResponseSchema = z.object({
  title: z.string().nullish(),
  author: z.string().nullish(),
  durationSeconds: z.number().nullish(),
  width: z.number().int().positive().nullish(),
  height: z.number().int().positive().nullish(),
  streams: z.array(
    z.object({ kind: z.enum(["video", "poster"]), mime: z.string(), url: z.string() }),
  ),
});

function videoId(url: URL): string | null {
  for (const re of ID_RES) {
    const match = re.exec(url.toString());
    if (match) return match[1];
  }
  return null;
}

function authSuffix(env: Env, separator: "?" | "&"): string {
  return env.RESOLVER_TOKEN ? `${separator}t=${encodeURIComponent(env.RESOLVER_TOKEN)}` : "";
}

async function callResolver(env: Env, resolveUrl: string, id: string): Promise<Response> {
  const body = JSON.stringify({ url: resolveUrl, maxHeight: 1080, maxBytes: MAX_VIDEO_BYTES });
  // An explicit RESOLVER_URL wins over the container binding: it is the override
  // for local development, tests, and any non-container deployment.
  if (env.RESOLVER_URL) {
    const target = `${env.RESOLVER_URL.replace(/\/$/, "")}/resolve${authSuffix(env, "?")}`;
    try {
      const res = await httpFetch(target, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": USER_AGENT },
        body,
      });
      return res;
    } catch (err) {
      console.log("resolver-fetch-error", String(err));
      throw err;
    }
  }
  if (env.RESOLVER_CONTAINER) {
    const stub = env.RESOLVER_CONTAINER.getByName("resolver");
    return stub.fetch(
      new Request("http://container/resolve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }),
    );
  }
  void id;
  throw new AdapterError("resolver_unreachable", "no resolver transport configured");
}

export const youtubeAdapter: PlatformAdapter = {
  platform: "youtube",

  match: (url) => ID_RES.some((re) => re.test(url.toString())),

  canonical: (url) => `https://www.youtube.com/watch?v=${videoId(url)}`,

  async resolve(url, deps): Promise<ResolvedPost> {
    const id = videoId(url);
    if (!id) throw new AdapterError("not_found");
    const res = await callResolver(deps.env, url.toString(), id);

    if (res.status === 422) {
      const cover = await fetchCover(id);
      if (!cover) throw new AdapterError("no_content");
      return {
        authorName: null,
        authorHandle: null,
        text: `Video unarchived by resolver (${id}).`,
        publishedAt: null,
        media: [{ kind: "image", url: cover }],
        videoDegraded: true,
      };
    }
    if (!res.ok) throw new AdapterError("resolver_unreachable", `resolver ${res.status}`);

    const parsed = ResolverResponseSchema.safeParse(await res.json());
    if (!parsed.success) throw new AdapterError("resolver_unreachable", "resolver shape");
    const data = parsed.data;
    if (data.streams.length === 0) throw new AdapterError("no_content");

    // The resolver serves merged files at relative paths; workerd fetch has no
    // base URL, so join them against the configured resolver origin here.
    const base = deps.env.RESOLVER_URL?.replace(/\/$/, "") ?? "";
    const join = (url: string): string => {
      if (url.startsWith("http")) return url;
      const full = `${base}${url}`;
      return `${full}${authSuffix(deps.env, full.includes("?") ? "&" : "?")}`;
    };
    return {
      authorName: data.author ?? null,
      authorHandle: null,
      text: data.title ?? null,
      publishedAt: null,
      media: data.streams.map((s) =>
        s.kind === "poster"
          ? { kind: "poster" as const, url: join(s.url) }
          : {
              kind: "video" as const,
              url: join(s.url),
              width: data.width ?? undefined,
              height: data.height ?? undefined,
            },
      ),
      videoDegraded: false,
    };
  },
};

async function fetchCover(id: string): Promise<string | null> {
  for (const name of ["maxresdefault", "hqdefault"]) {
    const cover = `https://i.ytimg.com/vi/${id}/${name}.jpg`;
    try {
      const res = await httpFetch(cover, { method: "HEAD", headers: { "user-agent": USER_AGENT } });
      if (res.ok && name === "maxresdefault") return cover;
      if (res.ok) return cover;
    } catch {}
  }
  return null;
}

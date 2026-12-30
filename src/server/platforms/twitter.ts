import { z } from "zod";
import { MAX_MEDIA_PER_POST, TEXT_CAP_CHARS } from "../../shared/api";
import { httpFetch } from "../infra/http";
import { AdapterError, type PlatformAdapter, type ResolvedMedia, type ResolvedPost } from "./index";
import { USER_AGENT } from "./user-agent";

const STATUS_RE =
  /^https?:\/\/(?:www\.)?(?:x|twitter|fxtwitter|vxtwitter)\.com\/(?:i\/status|[^/]+\/status(?:es)?)\/(\d+)/;

const FxVideoFormatSchema = z.object({
  url: z.string().optional(),
  container: z.string().optional(),
  bitrate: z.number().int().nonnegative().optional(),
});

const FxTweetSchema = z.object({
  text: z.string().optional(),
  created_timestamp: z.number().optional(),
  author: z.object({ name: z.string().optional(), screen_name: z.string().optional() }).optional(),
  media: z
    .object({
      photos: z.array(z.object({ url: z.string().optional() })).optional(),
      videos: z
        .array(
          z.object({
            url: z.string().optional(),
            thumbnail_url: z.string().optional(),
            width: z.number().int().positive().optional(),
            height: z.number().int().positive().optional(),
            formats: z.array(FxVideoFormatSchema).optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

function statusId(url: URL): string {
  const match = STATUS_RE.exec(url.toString());
  if (!match) throw new AdapterError("not_found", "bad-status-url");
  return match[1];
}

export const twitterAdapter: PlatformAdapter = {
  platform: "twitter",

  match: (url) => STATUS_RE.test(url.toString()),

  canonical: (url) => `https://x.com/i/status/${statusId(url)}`,

  async resolve(url, _deps): Promise<ResolvedPost> {
    const res = await httpFetch(`https://api.fxtwitter.com/status/${statusId(url)}`, {
      headers: { "user-agent": USER_AGENT },
    });
    if (res.status === 404) throw new AdapterError("not_found");
    if (!res.ok) throw new AdapterError("resolver_unreachable", `fxtwitter ${res.status}`);
    const parsed = z.object({ tweet: FxTweetSchema.optional() }).safeParse(await res.json());
    if (!parsed.success) throw new AdapterError("resolver_unreachable", "fxtwitter shape");
    const tweet = parsed.data.tweet;
    if (!tweet) throw new AdapterError("no_content");

    const media: ResolvedMedia[] = [];
    for (const photo of tweet.media?.photos ?? []) {
      if (photo.url && media.length < MAX_MEDIA_PER_POST)
        media.push({ kind: "image", url: photo.url });
    }
    for (const video of tweet.media?.videos ?? []) {
      if (!video.url || media.length >= MAX_MEDIA_PER_POST) continue;
      const formats = video.formats ?? [];
      const masterUrl = formats.find((f) => f.container === "m3u8" && f.url)?.url;
      const mp4Fallbacks = formats
        .filter((f) => f.container === "mp4" && f.url)
        .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))
        .map((f) => ({ url: f.url as string }));
      media.push({
        kind: "video",
        // Without a master playlist the top-bitrate single file stays the url.
        url: mp4Fallbacks[0]?.url ?? video.url,
        width: video.width,
        height: video.height,
        hls: masterUrl ? { masterUrl, mp4Fallbacks } : undefined,
      });
      if (video.thumbnail_url && media.length < MAX_MEDIA_PER_POST)
        media.push({ kind: "poster", url: video.thumbnail_url });
    }

    const text = tweet.text ? tweet.text.slice(0, TEXT_CAP_CHARS) : null;
    if (!text && media.length === 0) throw new AdapterError("no_content");

    return {
      authorName: tweet.author?.name ?? null,
      authorHandle: tweet.author?.screen_name ?? null,
      text,
      // fxtwitter reports epoch seconds; the contract carries milliseconds.
      publishedAt: tweet.created_timestamp ? tweet.created_timestamp * 1000 : null,
      media,
    };
  },
};

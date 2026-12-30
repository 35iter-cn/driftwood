import type { Env } from "../env";
import { findPostById, mediaRowsForPosts, toPostView } from "../infra/db";

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function absolute(origin: string, url: string): string {
  return url.startsWith("/") ? origin + url : url;
}

export async function buildOgTags(
  env: Env,
  postId: string,
  origin: string,
): Promise<{ title: string; tags: string } | null> {
  const row = await findPostById(env, postId);
  if (!row) return null;
  const mediaMap = await mediaRowsForPosts(env, [row.id]);
  const view = toPostView(row, mediaMap.get(row.id) ?? []);
  const author = view.authorName ?? view.authorHandle ?? "Driftwood";
  const firstLine = (view.text ?? "").split("\n")[0].slice(0, 80);
  const title = firstLine ? `${firstLine} — ${author}` : `${author} on Driftwood`;
  const description = (view.text ?? `Archived post from ${view.platform}`)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
  const cover = view.media.find((m) => m.kind === "image" || m.kind === "poster")?.url;
  const lines = [
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:url" content="${esc(`${origin}/p/${view.id}`)}" />`,
    `<meta property="og:locale" content="zh_CN" />`,
    `<meta property="og:site_name" content="Driftwood" />`,
    `<meta name="twitter:card" content="${cover ? "summary_large_image" : "summary"}" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
  ];
  if (cover) {
    const image = absolute(origin, cover);
    // Mirrors the known-good card recipe from 35iter.cn: serve og images
    // through Cloudflare Image Resizing so crawlers fetch a small thumb.
    const thumb = image.startsWith(origin)
      ? `${origin}/cdn-cgi/image/width=600,format=auto${image.slice(origin.length)}`
      : image;
    lines.push(
      `<meta property="og:image" content="${esc(thumb)}" />`,
      `<meta name="twitter:image" content="${esc(thumb)}" />`,
    );
  }
  return { title: esc(title), tags: lines.join("\n") };
}

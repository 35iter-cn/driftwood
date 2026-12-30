import { MAX_HLS_LADDER_BYTES } from "../../shared/api";
import type { Env } from "../env";
import { type FetchLike, serveStoredMedia } from "./media";

export interface HlsLadderRef {
  masterUrl: string;
}

export interface HlsLadderResult {
  r2Key: string;
  contentType: string;
  byteSize: number;
  objectCount: number;
}

interface Rendition {
  playlistUrl: string;
  bandwidth: number;
  audioGroupId: string | null;
}

interface ParsedPlaylist {
  mapUrl: string | null;
  segmentUrls: string[];
  durationSec: number;
}

const AUDIO_ESTIMATE_BPS = 200_000;

function ladderPath(url: string): string {
  return new URL(url).pathname.replace(/^\//, "");
}

function servedUri(postId: string, url: string): string {
  return `/api/hls/${postId}/${ladderPath(url)}`;
}

function attributeUris(line: string): string[] {
  const out: string[] = [];
  const re = /URI=(?:"([^"]+)"|'([^']+)')/g;
  for (;;) {
    const match = re.exec(line);
    if (match === null) break;
    const value = match[1] ?? match[2];
    if (value !== undefined) out.push(value);
  }
  return out;
}

export function parseMasterPlaylist(
  text: string,
  baseUrl: string,
): { renditions: Rendition[]; audioGroups: Map<string, string> } {
  const lines = text.split("\n");
  const audioGroups = new Map<string, string>();
  const renditions: Rendition[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("#EXT-X-MEDIA:") && /TYPE=AUDIO/i.test(line)) {
      const group = /GROUP-ID="([^"]+)"/.exec(line)?.[1];
      const uri = attributeUris(line)[0];
      if (group && uri) audioGroups.set(group, new URL(uri, baseUrl).toString());
      continue;
    }
    if (line.startsWith("#EXT-X-STREAM-INF")) {
      const bandwidth = Number(/BANDWIDTH=(\d+)/.exec(line)?.[1] ?? 0);
      const audioGroupId = /AUDIO="([^"]+)"/.exec(line)?.[1] ?? null;
      let j = i + 1;
      while (j < lines.length && (lines[j].trim() === "" || lines[j].trim().startsWith("#"))) j++;
      const uri = lines[j]?.trim();
      if (uri && j < lines.length) {
        renditions.push({ playlistUrl: new URL(uri, baseUrl).toString(), bandwidth, audioGroupId });
        i = j;
      }
    }
  }
  return { renditions, audioGroups };
}

export function parseMediaPlaylist(text: string, baseUrl: string): ParsedPlaylist {
  const lines = text.split("\n");
  let mapUrl: string | null = null;
  const segmentUrls: string[] = [];
  let durationSec = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith("#EXT-X-MAP:")) {
      const uri = attributeUris(line)[0];
      if (uri) mapUrl = new URL(uri, baseUrl).toString();
      continue;
    }
    if (line.startsWith("#EXTINF:")) {
      durationSec += Number(/#EXTINF:([\d.]+)/.exec(line)?.[1] ?? 0);
      continue;
    }
    if (!line || line.startsWith("#")) continue;
    segmentUrls.push(new URL(line, baseUrl).toString());
  }
  return { mapUrl, segmentUrls, durationSec };
}

function rewriteManifest(
  text: string,
  baseUrl: string,
  rewrite: (absoluteUrl: string) => string,
): string {
  return text
    .split("\n")
    .map((line) => {
      if (/URI=(?:"[^"]+"|'[^']+')/.test(line)) {
        return line.replace(
          /URI=(?:"([^"]+)"|'([^']+)')/g,
          (_all, dq: string | undefined, sq: string | undefined) => {
            const value = dq ?? (sq as string);
            return `URI="${rewrite(new URL(value, baseUrl).toString())}"`;
          },
        );
      }
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return line;
      return rewrite(new URL(trimmed, baseUrl).toString());
    })
    .join("\n");
}

export function rewritePlaylist(text: string, playlistUrl: string, postId: string): string {
  return rewriteManifest(text, playlistUrl, (absolute) => servedUri(postId, absolute));
}

async function fetchTextWithRetry(url: string, fetchImpl: FetchLike): Promise<string | null> {
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 300));
    try {
      const res = await fetchImpl(url);
      if (res.ok) return await res.text();
      lastError = `http-${res.status}`;
    } catch (err) {
      lastError = String(err);
    }
  }
  console.log("hls-fetch-fail", url, lastError);
  return null;
}

interface StoredObject {
  key: string;
  bytes: number;
}

async function putObject(
  env: Env,
  key: string,
  url: string,
  contentType: string,
  fetchImpl: FetchLike,
): Promise<StoredObject | null> {
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 300));
    try {
      const res = await fetchImpl(url);
      if (!res.ok || !res.body) {
        lastError = `http-${res.status}`;
        continue;
      }
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        chunks.push(value);
      }
      const parts: BlobPart[] = chunks as unknown as BlobPart[];
      await env.MEDIA.put(key, new Blob(parts), { httpMetadata: { contentType } });
      return { key, bytes: size };
    } catch (err) {
      lastError = String(err);
    }
  }
  console.log("hls-put-fail", url, lastError);
  return null;
}

export function hlsContentType(path: string): string {
  if (path.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
  if (path.endsWith(".m4s")) return "video/iso.segment";
  if (path.endsWith(".mp4")) return "video/mp4";
  return "application/octet-stream";
}

export function pruneMasterPlaylist(
  text: string,
  baseUrl: string,
  keptPlaylistUrls: Set<string>,
  usedAudioGroups: Set<string>,
): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("#EXT-X-MEDIA:") && /TYPE=AUDIO/i.test(line)) {
      const group = /GROUP-ID="([^"]+)"/.exec(line)?.[1];
      if (group && !usedAudioGroups.has(group)) continue;
      out.push(lines[i]);
      continue;
    }
    if (line.startsWith("#EXT-X-STREAM-INF")) {
      let j = i + 1;
      while (j < lines.length && (lines[j].trim() === "" || lines[j].trim().startsWith("#"))) j++;
      const uri = lines[j]?.trim();
      const resolved = uri ? new URL(uri, baseUrl).toString() : "";
      if (!uri || !keptPlaylistUrls.has(resolved)) {
        i = j;
        continue;
      }
      out.push(lines[i], lines[j]);
      i = j;
      continue;
    }
    out.push(lines[i]);
  }
  return out.join("\n");
}

export async function serveLadderObject(
  env: Env,
  postId: string,
  path: string,
  rangeHeader: string | undefined,
): Promise<Response | null> {
  return serveStoredMedia(env, `posts/${postId}/hls/${path}`, hlsContentType(path), rangeHeader);
}

export async function storeHlsLadder(
  env: Env,
  postId: string,
  ref: HlsLadderRef,
  fetchImpl: FetchLike = (url) => fetch(url),
): Promise<HlsLadderResult | null> {
  const masterText = await fetchTextWithRetry(ref.masterUrl, fetchImpl);
  if (masterText === null) return null;
  const { renditions, audioGroups } = parseMasterPlaylist(masterText, ref.masterUrl);
  if (renditions.length === 0) {
    console.log("hls-ladder-abort", postId, "no-renditions");
    return null;
  }

  const playlistUrls = [
    ...new Set([...renditions.map((r) => r.playlistUrl), ...audioGroups.values()]),
  ];
  const playlistTexts = new Map<string, string>();
  const fetched = await Promise.all(playlistUrls.map((u) => fetchTextWithRetry(u, fetchImpl)));
  for (let i = 0; i < playlistUrls.length; i++) {
    const text = fetched[i];
    if (text === null) {
      console.log("hls-ladder-abort", postId, "subplaylist", playlistUrls[i]);
      return null;
    }
    playlistTexts.set(playlistUrls[i], text);
  }

  const parsed = new Map<string, ParsedPlaylist>();
  for (const url of playlistUrls) {
    parsed.set(url, parseMediaPlaylist(playlistTexts.get(url) as string, url));
  }
  for (const rendition of renditions) {
    const info = parsed.get(rendition.playlistUrl) as ParsedPlaylist;
    if (info.segmentUrls.length === 0) return null;
  }

  const estimate = (kept: Rendition[]): number => {
    let total = 0;
    for (const r of kept) {
      const info = parsed.get(r.playlistUrl) as ParsedPlaylist;
      total += (r.bandwidth / 8) * info.durationSec;
    }
    const usedAudio = new Set(
      kept.map((r) => r.audioGroupId).filter((g): g is string => g !== null),
    );
    for (const group of usedAudio) {
      const uri = audioGroups.get(group);
      if (!uri) continue;
      const info = parsed.get(uri);
      total += (AUDIO_ESTIMATE_BPS / 8) * (info?.durationSec ?? 0);
    }
    return total;
  };

  const byBandwidthDesc = [...renditions].sort((a, b) => b.bandwidth - a.bandwidth);
  let kept = byBandwidthDesc;
  while (kept.length > 1 && estimate(kept) > MAX_HLS_LADDER_BYTES) kept = kept.slice(0, -1);
  if (estimate(kept) > MAX_HLS_LADDER_BYTES) {
    console.log("hls-ladder-abort", postId, "over-budget", Math.round(estimate(kept) / 1e6));
    return null;
  }

  const budget = { bytes: 0, exceeded: false };
  let objectCount = 0;
  const accounted = (stored: StoredObject): boolean => {
    budget.bytes += stored.bytes;
    objectCount += 1;
    if (budget.bytes > MAX_HLS_LADDER_BYTES) budget.exceeded = true;
    return !budget.exceeded;
  };

  const usedAudioGroups = new Set(
    kept.map((r) => r.audioGroupId).filter((g): g is string => g !== null),
  );
  const keptPlaylistUrls = new Set(kept.map((r) => r.playlistUrl));

  const storeRendition = async (rendition: Rendition): Promise<boolean> => {
    const playlistUrl = rendition.playlistUrl;
    const info = parsed.get(playlistUrl) as ParsedPlaylist;
    if (info.mapUrl) {
      const stored = await putObject(
        env,
        `posts/${postId}/hls/${ladderPath(info.mapUrl)}`,
        info.mapUrl,
        "video/mp4",
        fetchImpl,
      );
      if (!stored || !accounted(stored)) return false;
    }
    for (const segmentUrl of info.segmentUrls) {
      const stored = await putObject(
        env,
        `posts/${postId}/hls/${ladderPath(segmentUrl)}`,
        segmentUrl,
        "video/iso.segment",
        fetchImpl,
      );
      if (!stored || !accounted(stored)) return false;
    }
    const rewritten = rewritePlaylist(
      playlistTexts.get(playlistUrl) as string,
      playlistUrl,
      postId,
    );
    const key = `posts/${postId}/hls/${ladderPath(playlistUrl)}`;
    await env.MEDIA.put(key, new Blob([rewritten]), {
      httpMetadata: { contentType: "application/vnd.apple.mpegurl" },
    });
    budget.bytes += rewritten.length;
    objectCount += 1;
    return true;
  };

  const storeAudioGroup = async (groupId: string): Promise<boolean> => {
    const uri = audioGroups.get(groupId) as string;
    const info = parsed.get(uri) as ParsedPlaylist;
    if (info.mapUrl) {
      const stored = await putObject(
        env,
        `posts/${postId}/hls/${ladderPath(info.mapUrl)}`,
        info.mapUrl,
        "video/mp4",
        fetchImpl,
      );
      if (!stored || !accounted(stored)) return false;
    }
    for (const segmentUrl of info.segmentUrls) {
      const stored = await putObject(
        env,
        `posts/${postId}/hls/${ladderPath(segmentUrl)}`,
        segmentUrl,
        "video/iso.segment",
        fetchImpl,
      );
      if (!stored || !accounted(stored)) return false;
    }
    const rewritten = rewritePlaylist(playlistTexts.get(uri) as string, uri, postId);
    const key = `posts/${postId}/hls/${ladderPath(uri)}`;
    await env.MEDIA.put(key, new Blob([rewritten]), {
      httpMetadata: { contentType: "application/vnd.apple.mpegurl" },
    });
    budget.bytes += rewritten.length;
    objectCount += 1;
    return true;
  };

  const results = await Promise.all([
    ...kept.map((r) => storeRendition(r)),
    ...[...usedAudioGroups].map((g) => storeAudioGroup(g)),
  ]);
  if (results.includes(false) || budget.exceeded) {
    console.log(
      "hls-ladder-abort",
      postId,
      "download",
      budget.exceeded ? "budget-exceeded" : "object-failure",
    );
    return null;
  }
  console.log("hls-ladder-stored", postId, objectCount + 1, budget.bytes);

  const prunedMaster = pruneMasterPlaylist(
    masterText,
    ref.masterUrl,
    keptPlaylistUrls,
    usedAudioGroups,
  );
  const rewrittenMaster = rewritePlaylist(prunedMaster, ref.masterUrl, postId);
  const masterKey = `posts/${postId}/hls/master.m3u8`;
  await env.MEDIA.put(masterKey, new Blob([rewrittenMaster]), {
    httpMetadata: { contentType: "application/vnd.apple.mpegurl" },
  });

  return {
    r2Key: masterKey,
    contentType: "application/vnd.apple.mpegurl",
    byteSize: budget.bytes + rewrittenMaster.length,
    objectCount: objectCount + 1,
  };
}

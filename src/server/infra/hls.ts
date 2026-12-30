import {
  type CarryPlaylistPlan,
  MAX_HLS_LADDER_BYTES,
  OBJECT_FETCH_TIMEOUT_MS,
} from "../../shared/api";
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

export type AdvanceOutcome = "done" | "continue" | "impossible";

export interface AdvanceResult {
  outcome: AdvanceOutcome;
  result?: HlsLadderResult;
  carryPlans?: CarryPlaylistPlan[];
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

const ladderPrefix = (postId: string): string => `posts/${postId}/hls/`;

async function storedLadderSizes(env: Env, postId: string): Promise<Map<string, number>> {
  const prefix = ladderPrefix(postId);
  const sizes = new Map<string, number>();
  let cursor: string | undefined;
  do {
    const listed = await env.MEDIA.list({
      prefix,
      limit: 1000,
      ...(cursor ? { cursor } : {}),
    });
    for (const object of listed.objects) sizes.set(object.key.slice(prefix.length), object.size);
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  return sizes;
}

interface LadderObject {
  url: string;
  key: string;
  contentType: string;
}

// Free-plan Workers allow 50 external subrequests per invocation; one chunk
// advances the ladder as far as that budget allows and reports whether more
// continuations are needed. Progress lives in R2 itself: objects already
// stored are skipped via a prefix listing, so every call is idempotent.
export async function advanceHlsLadder(
  env: Env,
  postId: string,
  ref: HlsLadderRef,
  externalBudget: number,
  fetchImpl: FetchLike = (url) =>
    fetch(url, { signal: AbortSignal.timeout(OBJECT_FETCH_TIMEOUT_MS) }),
  carriedPlans?: CarryPlaylistPlan[],
): Promise<AdvanceResult> {
  let used = 0;
  const cached = carriedPlans?.find((plan) => plan.masterUrl === ref.masterUrl);
  let masterText: string | null;
  if (cached) {
    masterText = cached.masterText;
  } else {
    masterText = await fetchTextWithRetry(ref.masterUrl, fetchImpl);
    used += 1;
  }
  if (masterText === null) return { outcome: "continue" };
  const { renditions, audioGroups } = parseMasterPlaylist(masterText, ref.masterUrl);
  if (renditions.length === 0) return { outcome: "done" };

  const playlistUrls = [
    ...new Set([...renditions.map((r) => r.playlistUrl), ...audioGroups.values()]),
  ];
  const playlistTexts = new Map<string, string>();
  if (cached) {
    for (const [url, text] of cached.playlistTexts) playlistTexts.set(url, text);
    for (const url of playlistUrls) {
      if (!playlistTexts.has(url)) return { outcome: "continue" };
    }
  } else {
    for (const url of playlistUrls) {
      const text = await fetchTextWithRetry(url, fetchImpl);
      used += 1;
      if (text === null) return { outcome: "continue" };
      playlistTexts.set(url, text);
    }
  }
  const carriedPlanFor = (candidates: Rendition[], usedAudio: Set<string>): CarryPlaylistPlan => ({
    masterUrl: ref.masterUrl,
    keptPlaylistUrls: candidates.map((r) => r.playlistUrl),
    audioGroupUris: [...usedAudio].map((g) => audioGroups.get(g) as string),
    masterText,
    playlistTexts: [...playlistTexts.entries()],
  });

  const parsed = new Map<string, ParsedPlaylist>();
  for (const url of playlistUrls) {
    parsed.set(url, parseMediaPlaylist(playlistTexts.get(url) as string, url));
  }

  const estimate = (candidates: Rendition[]): number => {
    let total = 0;
    for (const r of candidates) {
      const info = parsed.get(r.playlistUrl) as ParsedPlaylist;
      total += (r.bandwidth / 8) * info.durationSec;
    }
    const usedAudio = new Set(
      candidates.map((r) => r.audioGroupId).filter((g): g is string => g !== null),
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
    console.log("hls-ladder-impossible", postId, "over-budget", Math.round(estimate(kept) / 1e6));
    return { outcome: "impossible" };
  }

  const needed: LadderObject[] = [];
  const pushSet = (playlistUrl: string): boolean => {
    const info = parsed.get(playlistUrl) as ParsedPlaylist;
    if (info.segmentUrls.length === 0) return false;
    if (info.mapUrl) {
      needed.push({
        url: info.mapUrl,
        key: `posts/${postId}/hls/${ladderPath(info.mapUrl)}`,
        contentType: "video/mp4",
      });
    }
    for (const segmentUrl of info.segmentUrls) {
      needed.push({
        url: segmentUrl,
        key: `posts/${postId}/hls/${ladderPath(segmentUrl)}`,
        contentType: "video/iso.segment",
      });
    }
    return true;
  };
  for (const rendition of kept) {
    if (!pushSet(rendition.playlistUrl)) return { outcome: "impossible" };
  }
  const usedAudioGroups = new Set(
    kept.map((r) => r.audioGroupId).filter((g): g is string => g !== null),
  );
  for (const group of usedAudioGroups) pushSet(audioGroups.get(group) as string);

  const existing = await storedLadderSizes(env, postId);
  const pending = needed.filter((o) => !existing.has(o.key));
  const storedKeys = new Set<string>();
  // Workers allow six connections waiting for headers per invocation; window
  // the downloads so one hop fills its subrequest budget far faster.
  for (let i = 0; i < pending.length && used < externalBudget; ) {
    const batch = pending.slice(i, i + Math.min(6, externalBudget - used));
    i += batch.length;
    used += batch.length;
    const storedBatch = await Promise.all(
      batch.map((object) => putObject(env, object.key, object.url, object.contentType, fetchImpl)),
    );
    for (let j = 0; j < batch.length; j++) {
      const stored = storedBatch[j];
      if (stored) storedKeys.add(batch[j].key);
    }
  }

  const complete = needed.every((o) => existing.has(o.key) || storedKeys.has(o.key));
  if (!complete) {
    return { outcome: "continue", carryPlans: [carriedPlanFor(kept, usedAudioGroups)] };
  }

  for (const rendition of kept) {
    await env.MEDIA.put(
      `posts/${postId}/hls/${ladderPath(rendition.playlistUrl)}`,
      new Blob([
        rewritePlaylist(
          playlistTexts.get(rendition.playlistUrl) as string,
          rendition.playlistUrl,
          postId,
        ),
      ]),
      { httpMetadata: { contentType: "application/vnd.apple.mpegurl" } },
    );
  }
  for (const group of usedAudioGroups) {
    const uri = audioGroups.get(group) as string;
    await env.MEDIA.put(
      `posts/${postId}/hls/${ladderPath(uri)}`,
      new Blob([rewritePlaylist(playlistTexts.get(uri) as string, uri, postId)]),
      { httpMetadata: { contentType: "application/vnd.apple.mpegurl" } },
    );
  }
  const prunedMaster = pruneMasterPlaylist(
    masterText,
    ref.masterUrl,
    new Set(kept.map((r) => r.playlistUrl)),
    usedAudioGroups,
  );
  const masterKey = `posts/${postId}/hls/master.m3u8`;
  await env.MEDIA.put(masterKey, new Blob([rewritePlaylist(prunedMaster, ref.masterUrl, postId)]), {
    httpMetadata: { contentType: "application/vnd.apple.mpegurl" },
  });

  const totals = await storedLadderSizes(env, postId);
  const prefixLength = ladderPrefix(postId).length;
  const ladderKeys = new Set([
    ...needed.map((o) => o.key),
    ...kept.map((r) => `posts/${postId}/hls/${ladderPath(r.playlistUrl)}`),
    ...[...usedAudioGroups].map(
      (g) => `posts/${postId}/hls/${ladderPath(audioGroups.get(g) as string)}`,
    ),
    masterKey,
  ]);
  let byteSize = 0;
  for (const key of ladderKeys) byteSize += totals.get(key.slice(prefixLength)) ?? 0;
  console.log("hls-ladder-stored", postId, ladderKeys.size, byteSize);

  return {
    outcome: "done",
    result: {
      r2Key: masterKey,
      contentType: "application/vnd.apple.mpegurl",
      byteSize,
      objectCount: ladderKeys.size,
    },
  };
}

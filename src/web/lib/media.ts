import type { MediaKind, MediaView } from "../../shared/api";

export function isVideoKind(kind: MediaKind): boolean {
  return kind === "video" || kind === "hls";
}

export function slidesOf(media: MediaView[]): MediaView[] {
  const videos = media.filter((m) => isVideoKind(m.kind));
  const rest = media.filter((m) => !isVideoKind(m.kind) && m.kind !== "poster");
  return [...videos, ...rest];
}

export function postersOf(media: MediaView[]): MediaView[] {
  return media.filter((m) => m.kind === "poster");
}

export function hasPortraitVideo(media: MediaView[]): boolean {
  return media.some((m) => isVideoKind(m.kind) && m.width && m.height && m.height > m.width);
}

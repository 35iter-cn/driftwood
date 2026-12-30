import type { MediaView } from "../../shared/api";

export function slidesOf(media: MediaView[]): MediaView[] {
  const videos = media.filter((m) => m.kind === "video");
  const rest = media.filter((m) => m.kind !== "video" && m.kind !== "poster");
  return [...videos, ...rest];
}

export function postersOf(media: MediaView[]): MediaView[] {
  return media.filter((m) => m.kind === "poster");
}

export function hasPortraitVideo(media: MediaView[]): boolean {
  return media.some((m) => m.kind === "video" && m.width && m.height && m.height > m.width);
}

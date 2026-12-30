import { describe, expect, it } from "vitest";
import type { MediaView } from "../../src/shared/api";
import { hasPortraitVideo, isVideoKind, postersOf, slidesOf } from "../../src/web/lib/media";

const view = (kind: MediaView["kind"]): MediaView => ({
  kind,
  url: `/api/media/p/0`,
  contentType: kind === "hls" ? "application/vnd.apple.mpegurl" : "video/mp4",
  byteSize: 1,
});

describe("isVideoKind and slidesOf", () => {
  it("treats hls like video for carousel ordering and portrait detection", () => {
    const media = [view("image"), view("hls"), view("poster")];
    expect(isVideoKind("hls")).toBe(true);
    expect(isVideoKind("video")).toBe(true);
    expect(isVideoKind("image")).toBe(false);
    expect(isVideoKind("poster")).toBe(false);
    const slides = slidesOf(media);
    expect(slides[0].kind).toBe("hls");
    expect(slides[1].kind).toBe("image");
    expect(postersOf(media)).toHaveLength(1);
    expect(hasPortraitVideo([{ ...view("hls"), width: 720, height: 1280 }])).toBe(true);
  });
});

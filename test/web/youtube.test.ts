import { describe, expect, it } from "vitest";
import { youtubeAdapter } from "../../src/server/platforms/youtube";

describe("youtube canonical urls", () => {
  it("normalizes every watch form to a single key", () => {
    const cases: Array<[string, string]> = [
      [
        "https://www.youtube.com/watch?v=jNQXAC9IVRw&t=42s",
        "https://www.youtube.com/watch?v=jNQXAC9IVRw",
      ],
      ["https://youtu.be/jNQXAC9IVRw?si=abc", "https://www.youtube.com/watch?v=jNQXAC9IVRw"],
      ["https://m.youtube.com/shorts/jNQXAC9IVRw", "https://www.youtube.com/watch?v=jNQXAC9IVRw"],
      [
        "https://www.youtube.com/live/jNQXAC9IVRw?feature=share",
        "https://www.youtube.com/watch?v=jNQXAC9IVRw",
      ],
    ];
    for (const [input, expected] of cases) {
      expect(youtubeAdapter.canonical(new URL(input))).toBe(expected);
    }
    expect(youtubeAdapter.match(new URL("https://example.com/watch?v=jNQXAC9IVRw"))).toBe(false);
    expect(youtubeAdapter.match(new URL("https://x.com/i/status/1"))).toBe(false);
  });
});

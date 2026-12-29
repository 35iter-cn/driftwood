import { describe, expect, it } from "vitest";
import { genericAdapter } from "../../src/server/platforms/generic";
import { twitterAdapter } from "../../src/server/platforms/twitter";

describe("canonical urls", () => {
  it("normalizes twitter status variants to a single key", () => {
    expect(twitterAdapter.canonical(new URL("https://x.com/i/status/123?s=20"))).toBe(
      "https://x.com/i/status/123",
    );
    expect(
      twitterAdapter.canonical(new URL("http://www.twitter.com/someone/statuses/123/photo/1")),
    ).toBe("https://x.com/i/status/123");
    expect(twitterAdapter.canonical(new URL("https://vxtwitter.com/user/status/1234?t=0"))).toBe(
      "https://x.com/i/status/1234",
    );
  });

  it("strips tracking params, www and trailing slash for generic pages", () => {
    expect(
      genericAdapter.canonical(
        new URL("http://WWW.Example.com/page/?utm_source=x&fbclid=y&si=z#frag"),
      ),
    ).toBe("https://example.com/page");
    expect(genericAdapter.canonical(new URL("https://blog.example.org/post/"))).toBe(
      "https://blog.example.org/post",
    );
  });
});

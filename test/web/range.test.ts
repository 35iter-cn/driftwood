import { describe, expect, it } from "vitest";
import { parseRange } from "../../src/server/infra/media";

describe("parseRange", () => {
  it("parses closed, open-ended and suffix single ranges", () => {
    expect(parseRange("bytes=0-1023")).toEqual({ start: 0, end: 1023 });
    expect(parseRange("bytes=1000-")).toEqual({ start: 1000 });
    expect(parseRange("bytes=-500")).toEqual({ fromEnd: 500 });
  });

  it("collapses absent, malformed, multi-range and empty-suffix headers to null", () => {
    expect(parseRange(undefined)).toBeNull();
    expect(parseRange("")).toBeNull();
    expect(parseRange("bytes=0-1, 2-3")).toBeNull();
    expect(parseRange("items=0-10")).toBeNull();
    expect(parseRange("bytes=-")).toBeNull();
    expect(parseRange("bytes=0-0")).not.toBeNull();
  });

  it("rejects inverted ranges as whole-object requests", () => {
    expect(parseRange("bytes=500-100")).toBeNull();
  });
});

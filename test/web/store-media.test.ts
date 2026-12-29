import { describe, expect, it } from "vitest";
import type { Env } from "../../src/server/env";
import { storeMedia } from "../../src/server/infra/media";
import { MAX_IMAGE_BYTES } from "../../src/shared/api";

function okResponse(bytes: number): Response {
  const chunk = new Uint8Array(Math.min(bytes, 1024 * 1024));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let left = bytes;
      while (left > 0) {
        const size = Math.min(left, chunk.byteLength);
        controller.enqueue(chunk.slice(0, size));
        left -= size;
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "image/png" } });
}

describe("storeMedia", () => {
  it("retries once after a transient failure and stores the payload", async () => {
    let calls = 0;
    const puts: string[] = [];
    const env = {
      MEDIA: { put: async (key: string) => void puts.push(key) },
    } as unknown as Env;
    const stored = await storeMedia(
      env,
      "post1",
      { kind: "image", url: "https://resolver.example/file/tok" },
      0,
      async () => {
        calls += 1;
        if (calls === 1) throw new Error("connection reset");
        return okResponse(2048);
      },
    );
    expect(calls).toBe(2);
    expect(stored?.byteSize).toBe(2048);
    expect(stored?.r2Key).toBe("posts/post1/0.png");
    expect(puts).toEqual(["posts/post1/0.png"]);
  });

  it("gives up after two failures without writing R2", async () => {
    let calls = 0;
    const env = {
      MEDIA: { put: async () => void undefined },
    } as unknown as Env;
    const stored = await storeMedia(
      env,
      "post2",
      { kind: "image", url: "https://resolver.example/file/tok" },
      0,
      async () => {
        calls += 1;
        throw new Error("down");
      },
    );
    expect(stored).toBeNull();
    expect(calls).toBe(2);
  });

  it("skips payloads over the size cap without retrying", async () => {
    let calls = 0;
    const env = {
      MEDIA: { put: async () => void undefined },
    } as unknown as Env;
    const stored = await storeMedia(
      env,
      "post3",
      { kind: "image", url: "https://resolver.example/file/big" },
      0,
      async () => {
        calls += 1;
        return okResponse(MAX_IMAGE_BYTES + 1);
      },
    );
    expect(stored).toBeNull();
    expect(calls).toBe(1);
  });
});

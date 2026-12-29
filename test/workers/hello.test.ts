import { describe, expect, it } from "vitest";
import type { Env } from "../../src/server/index";
import server from "../../src/server/index";

const stubEnv = {} as unknown as Env;

describe("worker shell", () => {
  it("answers /api/health", async () => {
    const res = await server.fetch(
      new Request("http://localhost/api/health"),
      stubEnv,
      {} as unknown as ExecutionContext,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

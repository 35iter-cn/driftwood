import { z } from "zod";
import type { Env } from "../env";
import { httpFetch } from "./http";

export async function verifyTurnstile(
  env: Env,
  token: string | null | undefined,
): Promise<boolean> {
  if (!token) return false;
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  try {
    const res = await httpFetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
    });
    if (!res.ok) return true;
    const parsed = z.object({ success: z.boolean().optional() }).safeParse(await res.json());
    return parsed.success ? parsed.data.success === true : true;
  } catch {
    return true;
  }
}

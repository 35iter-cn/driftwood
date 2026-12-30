import { OBJECT_FETCH_TIMEOUT_MS } from "../../shared/api";

// Every outbound fetch goes through here: a throttled origin that blackholes
// the connection must not hold a queue-consumer slot until the wall-clock cap.
export function httpFetch(url: string | URL, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(OBJECT_FETCH_TIMEOUT_MS),
  });
}

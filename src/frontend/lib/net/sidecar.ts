// The Python sidecar's HTTP client: discovery (through the Rust handshake command),
// the bearer token, JSON calls and the error contract. Everything that talks to the
// server — the api facade, the socket, backend shims in later waves — goes through here.
import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";

export interface SidecarInfo {
  port: number;
  token: string;
}

const info: { current: SidecarInfo | null } = { current: null };

/** Forget the cached address (the server restarted on a new port); the next call re-reads the handshake. */
export function invalidateSidecarInfo(): void {
  info.current = null;
}

/** The server's address, waiting for the handshake file if it is still starting. */
export async function sidecarInfo(timeoutMs = 15_000): Promise<SidecarInfo> {
  if (info.current) return info.current;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      info.current = await invoke<SidecarInfo>("get_sidecar_info");
      return info.current;
    } catch (e) {
      if (Date.now() >= deadline) throw new Error(`Buddy's backend isn't running: ${String(e)}`);
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

const ErrorBody = z.object({ error: z.object({ code: z.string().optional(), message: z.string().optional() }).optional() });

/** One JSON request to the sidecar. Non-2xx bodies become thrown Errors with the server's message. */
export async function req<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  opts: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<T> {
  const { port, token } = await sidecarInfo();
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? 10_000);
  let res: Response;
  try {
    res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
    });
  } catch (e) {
    // connection refused usually means the server restarted on a new port
    invalidateSidecarInfo();
    throw e instanceof Error ? e : new Error(String(e));
  }
  if (!res.ok) {
    const parsed = ErrorBody.safeParse(await res.json().catch(() => null));
    // sidecar info may be stale after a server restart: forget it so the next call re-discovers
    if (res.status === 401) info.current = null;
    throw new Error(parsed.success ? (parsed.data.error?.message ?? res.statusText) : res.statusText);
  }
  const data: unknown = res.status === 204 ? undefined : await res.json();
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- like Db.select, this is the one unchecked boundary: the caller declares the shape and our own server guarantees it
  return data as T;
}

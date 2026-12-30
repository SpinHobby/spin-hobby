import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const API = "http://api.test";
const json = (status: number) => new Response("{}", { status, headers: { "content-type": "application/json" } });
/** What a host answers while the shop server behind it boots. */
const booting = () => new Response("<h1>Bad gateway</h1>", { status: 502, headers: { "content-type": "text/html" } });

/** Whether the shop server answers. */
let up: boolean;
let down: () => Promise<Response>;
let calls: string[];
// the module remembers the server's state for the whole page: a fresh one for each test
let server: typeof import("./serverStatus");
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  server = await import("./serverStatus");
  up = true;
  down = () => Promise.reject(new TypeError("Failed to fetch"));
  calls = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url.replace(API, "")}`);
    return up ? Promise.resolve(json(200)) : down();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const send = (method: string, path = "/orders") => server.watchedFetch(API, `${API}${path}`, { method });
const count = (call: string) => calls.filter((c) => c === call).length;

describe("the banner while the shop server is not answering", () => {
  it("clears by itself after one failed POST, which is never sent again", async () => {
    up = false;
    await expect(send("POST")).rejects.toThrow("unreachable");
    expect(server.serverState().state).toBe("down");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.serverState().state).toBe("down");
    up = true;
    await vi.advanceTimersByTimeAsync(4_000);
    expect(server.serverState()).toEqual({ state: "ok", since: null });
    expect(count("POST /orders")).toBe(1);
  });

  it("does the same when the POST met a booting server, whose answer the caller gets", async () => {
    up = false;
    down = () => Promise.resolve(booting());
    expect((await send("POST")).status).toBe(502);
    up = true;
    await vi.advanceTimersByTimeAsync(4_000);
    expect(server.serverState().state).toBe("ok");
    expect(count("POST /orders")).toBe(1);
  });

  it("clears however long the server was away, and then stops asking", async () => {
    up = false;
    await expect(send("POST")).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(server.serverState().state).toBe("down");
    up = true;
    await vi.advanceTimersByTimeAsync(4_000);
    expect(server.serverState().state).toBe("ok");
    const asked = calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(asked);
  });

  it("asks in one loop, however many requests failed", async () => {
    up = false;
    await Promise.allSettled([send("POST"), send("PUT"), send("DELETE")]);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(count("GET /health/live")).toBe(3); // at once, after 4 s and after 8 s
  });

  it("still sends a read again once the server is up", async () => {
    up = false;
    const read = send("GET", "/products");
    await vi.advanceTimersByTimeAsync(6_000);
    up = true;
    await vi.advanceTimersByTimeAsync(4_000);
    expect((await read).status).toBe(200);
    expect(count("GET /products")).toBe(2);
    expect(server.serverState().state).toBe("ok");
  });

  it("gives a read its own two minutes, even when a failed write had been waiting already", async () => {
    up = false;
    await expect(send("POST")).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(100_000);
    let failed = false;
    const read = send("GET", "/products").catch(() => (failed = true));
    await vi.advanceTimersByTimeAsync(110_000);
    expect(failed).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    await read;
    expect(failed).toBe(true);
  });

  it("an error of the shop server's own is an answer, not a server away", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(json(503)));
    expect((await send("POST")).status).toBe(503);
    expect(server.serverState().state).toBe("ok");
  });
});

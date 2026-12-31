import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type ApiRequest } from "../../lib/api";
import { useGleamshelfComputers } from "./gleamshelfComputers";
import { useJobNews } from "./useJobNews";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
const asked = vi.mocked(api);

/** Whether this window is in use, as the browser tells it: a return is reported by more than one event. */
let focused = true;
async function setFocus(on: boolean) {
  focused = on;
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event(on ? "focus" : "blur"));
  });
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The waits under way at the server, oldest first; an aborted one is taken out. */
interface Wait {
  query: URLSearchParams;
  answer: (version: number) => Promise<void>;
}
let waits: Wait[] = [];
const serverWithNews = (path: string, init?: ApiRequest) =>
  new Promise((resolve, reject) => {
    const wait: Wait = {
      query: new URLSearchParams(path.split("?")[1]),
      answer: (version) =>
        act(async () => {
          waits = waits.filter((w) => w !== wait);
          resolve({ version });
        }),
    };
    waits.push(wait);
    init?.signal?.addEventListener("abort", () => {
      waits = waits.filter((w) => w !== wait);
      reject(new Error("aborted"));
    });
  });

beforeEach(() => {
  vi.useFakeTimers();
  focused = true;
  waits = [];
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  asked.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a list of jobs waiting for news", () => {
  const show = (props = { active: true, every: 15_000 }) => {
    const load = vi.fn(async () => {});
    return { load, ...renderHook((p) => useJobNews("photos", load, p), { initialProps: props }) };
  };
  beforeEach(() => {
    asked.mockImplementation(serverWithNews as typeof api);
  });

  it("asks where the news is, then waits there without loading the list", async () => {
    const { load } = show();
    expect(waits).toHaveLength(1);
    expect(waits[0]!.query.toString()).toBe("kind=photos");
    await waits[0]!.answer(7);
    await pass(190_000);
    expect(waits).toHaveLength(1);
    expect(Object.fromEntries(waits[0]!.query)).toEqual({ kind: "photos", since: "7", seconds: "200", quiet: "15" });
    expect(asked).toHaveBeenCalledTimes(2);
    expect(load).not.toHaveBeenCalled();
  });

  it("loads the list on each answer and waits from there, holding progress back for the rest of the pace", async () => {
    const { load } = show();
    await waits[0]!.answer(7);
    await pass(40_000);
    await waits[0]!.answer(8);
    expect(load).toHaveBeenCalledTimes(1);
    expect(waits[0]!.query.get("since")).toBe("8");
    expect(waits[0]!.query.get("quiet")).toBe("15");
  });

  it("loads once for jobs that end quickly one after another, without losing the last of them", async () => {
    const { load } = show();
    await waits[0]!.answer(7);
    await pass(40_000);
    await waits[0]!.answer(8);
    expect(load).toHaveBeenCalledTimes(1);
    await waits[0]!.answer(9);
    await pass(4_999);
    expect(load).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(load).toHaveBeenCalledTimes(2);
    // the next wait starts from the news already shown, so whatever ended during the pause is told at once
    expect(waits[0]!.query.get("since")).toBe("9");
    await pass(60_000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not load for held-back news once the window is left, and loads at once on coming back", async () => {
    const { load } = show();
    await waits[0]!.answer(7);
    await waits[0]!.answer(8);
    await setFocus(false);
    await pass(600_000);
    expect(load).not.toHaveBeenCalled();
    await setFocus(true);
    await waits[0]!.answer(8);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("asks for progress at once when the list is older than the pace", async () => {
    let loaded = () => {};
    const { load } = show();
    load.mockImplementationOnce(() => new Promise<void>((resolve) => (loaded = resolve)));
    await waits[0]!.answer(7);
    await pass(5_000);
    await waits[0]!.answer(8);
    await pass(20_000);
    await act(async () => loaded());
    expect(waits[0]!.query.get("quiet")).toBe("0");
  });

  it("takes a new pace from the next wait on, without ending the one under way", async () => {
    const { rerender } = show({ active: true, every: 30_000 });
    await waits[0]!.answer(7);
    rerender({ active: true, every: 15_000 });
    expect(asked).toHaveBeenCalledTimes(2);
    await pass(5_000);
    await waits[0]!.answer(8);
    expect(waits[0]!.query.get("quiet")).toBe("15");
  });

  it("loads once when a wait ends without news, to show whether the photo computer is still on", async () => {
    const { load } = show();
    await waits[0]!.answer(7);
    await pass(200_000);
    await waits[0]!.answer(7);
    expect(load).toHaveBeenCalledTimes(1);
    expect(waits).toHaveLength(1);
  });

  it("waits for nothing while the window is not in use, and loads once on coming back", async () => {
    const { load } = show();
    await waits[0]!.answer(7);
    await setFocus(false);
    expect(waits).toHaveLength(0);
    await pass(600_000);
    expect(asked).toHaveBeenCalledTimes(2);
    await setFocus(true);
    expect(waits).toHaveLength(1);
    await waits[0]!.answer(9);
    expect(load).toHaveBeenCalledTimes(1);
    expect(waits[0]!.query.get("since")).toBe("9");
  });

  it("asks nothing without work, and stops when the work is done or the screen is left", async () => {
    const { rerender, unmount } = show({ active: false, every: 15_000 });
    expect(asked).not.toHaveBeenCalled();
    rerender({ active: true, every: 15_000 });
    expect(waits).toHaveLength(1);
    rerender({ active: false, every: 15_000 });
    expect(waits).toHaveLength(0);
    rerender({ active: true, every: 15_000 });
    unmount();
    expect(waits).toHaveLength(0);
  });

  it("loads the list at its pace from an older server, only while the window is in use", async () => {
    asked.mockRejectedValue(new Error("Route not found."));
    const { load } = show({ active: true, every: 30_000 });
    await pass(29_000);
    expect(load).not.toHaveBeenCalled();
    await pass(1_000);
    expect(load).toHaveBeenCalledTimes(1);
    await pass(60_000);
    expect(load).toHaveBeenCalledTimes(3);
    await setFocus(false);
    await pass(300_000);
    expect(load).toHaveBeenCalledTimes(3);
  });
});

describe("the Gleamshelf computers", () => {
  it("are asked for once a minute, only from the window in use, and once on coming back", async () => {
    asked.mockResolvedValue({ workers: [] });
    renderHook(() => useGleamshelfComputers());
    await pass(0);
    expect(asked).toHaveBeenCalledTimes(1);
    await pass(60_000);
    expect(asked).toHaveBeenCalledTimes(2);
    await setFocus(false);
    await pass(600_000);
    expect(asked).toHaveBeenCalledTimes(2);
    await setFocus(true);
    expect(asked).toHaveBeenCalledTimes(3);
  });

  const PC = { id: "pc", label: "Gaming PC", lastSeen: null, online: true, canCreateListings: true, working: 0 };
  const paths = () => asked.mock.calls.map(([path]) => path);

  it("are asked for without the photo computer's jobs", async () => {
    asked.mockResolvedValue({ workers: [PC] });
    const { result } = renderHook(() => useGleamshelfComputers());
    expect(result.current).toBeNull();
    await pass(0);
    expect(result.current).toEqual([PC]);
    expect(paths()).toEqual(["/admin/listing-jobs/workers"]);
  });

  it("are read from the list of jobs when the server is too old to tell them alone", async () => {
    asked.mockImplementation((async (path: string) => {
      if (path === "/admin/listing-jobs") return { jobs: [], workers: [PC] };
      throw Object.assign(new Error("Route not found."), { status: 404 });
    }) as typeof api);
    const { result } = renderHook(() => useGleamshelfComputers());
    await pass(0);
    expect(result.current).toEqual([PC]);
    expect(paths()).toEqual(["/admin/listing-jobs/workers", "/admin/listing-jobs"]);
  });

  it("stay as last shown when the server cannot answer, without asking it for the jobs", async () => {
    asked.mockResolvedValueOnce({ workers: [PC] });
    asked.mockRejectedValue(Object.assign(new Error("Can't reach the shop server."), { status: 0 }));
    const { result } = renderHook(() => useGleamshelfComputers());
    await pass(60_000);
    expect(result.current).toEqual([PC]);
    expect(paths()).toEqual(["/admin/listing-jobs/workers", "/admin/listing-jobs/workers"]);
  });

  it("are none, not still loading, when the first request fails for another reason than an older server", async () => {
    asked.mockRejectedValue(Object.assign(new Error("Something went wrong."), { status: 500 }));
    const { result } = renderHook(() => useGleamshelfComputers());
    await pass(0);
    expect(result.current).toEqual([]);
    expect(paths()).toEqual(["/admin/listing-jobs/workers"]);
  });
});

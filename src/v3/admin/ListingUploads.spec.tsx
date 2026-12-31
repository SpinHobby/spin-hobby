import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { PhotoSide } from "../types";
import { DEFAULT_SETTINGS } from "./data";
import { ListingUploads } from "./ListingUploads";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
vi.mock("./preparePhoto", () => ({ preparePhoto: async (f: File) => f }));
vi.mock("./inUse", () => ({ inUse: () => true, watchInUse: () => () => {} }));

const SEARCH_NOTE = "web search is not answering, so it cannot look products up; photos to list wait until it is back";
const MODEL_NOTE = "the vision model is not installed on it, so it can improve photos but not write drafts";
const computer = (over: object = {}) => ({
  id: "w1",
  label: "Gaming PC",
  lastSeen: "2026-12-29T10:00:00Z",
  online: true,
  canCreateListings: false,
  note: SEARCH_NOTE as string | null,
  searchRetryRequestedAt: null as string | null,
  searchRetryChecking: false,
  working: 0,
  ...over,
});
const ctx = (photo_max_side?: PhotoSide | null) =>
  ({ flash: vi.fn(), data: { settings: { ...DEFAULT_SETTINGS, photo_max_side } } }) as unknown as Ctx;
/** What the shop answers the next look with. */
let workers: object[];
let press: () => Promise<unknown>;
const pressed = () => vi.mocked(api).mock.calls.filter(([path]) => path === "/admin/listing-jobs/retry-search").length;
const looks = () => vi.mocked(api).mock.calls.filter(([path]) => path === "/admin/listing-jobs").length;

const show = async () => {
  render(<ListingUploads ctx={ctx()} onChanged={() => {}} />);
  await pass(0);
};
/** Lets time pass, at most 5 seconds at once: the screen is only drawn again after each step. */
const pass = async (ms: number) => {
  for (let left = ms; left >= 0; left -= 5_000) {
    await act(() => vi.advanceTimersByTimeAsync(Math.min(left, 5_000)));
    if (left <= 5_000) return;
  }
};
const button = () => screen.queryByRole<HTMLButtonElement>("button", { name: "Try search now" });
const tap = async () => {
  fireEvent.click(button()!);
  await pass(0);
};

beforeEach(() => {
  vi.useFakeTimers();
  workers = [computer()];
  press = async () => {
    workers = [computer({ searchRetryRequestedAt: "2026-12-29T10:01:00Z" })];
    return { success: true, asked: 1 };
  };
  vi.mocked(api)
    .mockReset()
    .mockImplementation(((path: string) =>
      path === "/admin/listing-jobs/retry-search"
        ? press()
        : Promise.resolve({ jobs: [], counts: { queued: 0, running: 0, done: 0, failed: 0, cancelled: 0 }, workers })) as typeof api);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Try search now", () => {
  it("is offered only when a connected photo computer says web search is not answering", async () => {
    for (const w of [computer({ note: MODEL_NOTE }), computer({ online: false }), computer({ canCreateListings: true, note: null })]) {
      workers = [w];
      await show();
      expect(button()).toBeNull();
      cleanup();
    }
    // of two, the one held up by web search is the one spoken of, whichever asked last
    workers = [computer({ id: "w2", label: "Laptop", note: MODEL_NOTE }), computer()];
    await show();
    expect(button()).toBeTruthy();
    expect(screen.getByText("Gaming PC")).toBeTruthy();
  });

  it("asks once, waits for the photo computer, and goes away when search answers again", async () => {
    await show();
    await tap();
    expect(pressed()).toBe(1);
    expect(button()!.disabled).toBe(true);
    expect(screen.getByText(/Asked the photo computer/)).toBeTruthy();
    workers = [computer({ canCreateListings: true, note: null })];
    await pass(5_000);
    expect(button()).toBeNull();
    expect(screen.getByText(/can write drafts/)).toBeTruthy();
    const before = looks();
    await pass(60_000);
    expect(looks()).toBe(before);
  });

  it("says so when search is still not answering, and can be pressed again", async () => {
    await show();
    await tap();
    workers = [computer({ searchRetryChecking: true })]; // picked up: its check is running, however long it takes
    await pass(60_000);
    expect(screen.getByText(/Asked the photo computer/)).toBeTruthy();
    expect(button()!.disabled).toBe(true);
    workers = [computer()]; // it asked for work again, with the same note
    await pass(5_000);
    expect(screen.getByText(/still not answering/)).toBeTruthy();
    expect(button()!.disabled).toBe(false);
    await tap();
    expect(pressed()).toBe(2);
    expect(screen.queryByText(/still not answering/)).toBeNull();
  });

  it("says so at the next look when the photo computer was done before it", async () => {
    await show();
    await tap();
    workers = [computer()];
    await pass(5_000);
    expect(screen.getByText(/still not answering/)).toBeTruthy();
  });

  it("keeps following a request a busy photo computer has not picked up, also one made before the page was opened", async () => {
    workers = [computer({ searchRetryRequestedAt: "2026-12-29T09:59:00Z" })];
    await show();
    expect(button()!.disabled).toBe(true);
    await pass(10 * 60_000);
    expect(button()!.disabled).toBe(true);
    workers = [computer({ canCreateListings: true, note: null })];
    await pass(15_000);
    expect(button()).toBeNull();
  });

  it("shows why when the shop refuses, and can be pressed again", async () => {
    press = () => Promise.reject(new Error("The shop could not be reached"));
    await show();
    await tap();
    expect(screen.getByRole("alert").textContent).toBe("The shop could not be reached");
    expect(button()!.disabled).toBe(false);
  });
});

describe("photos being worked on", () => {
  /** How many photos wait or are being worked on, and are done: what the shop answers the next look with. */
  let counts: { queued: number; running: number; done: number };
  /** The wait under way at the shop, if any. */
  let answer: ((version: number) => Promise<void>) | null;
  let waits: string[];
  /** What the shop does with a request for news, and with a look. */
  let news: () => Promise<unknown>;
  let look: () => Promise<unknown>;
  const onChanged = vi.fn();

  const showJobs = async () => {
    render(<ListingUploads ctx={ctx()} onChanged={onChanged} />);
    await pass(0);
  };

  beforeEach(() => {
    counts = { queued: 1, running: 0, done: 0 };
    answer = null;
    waits = [];
    onChanged.mockReset();
    news = () =>
      new Promise((resolve) => {
        answer = (version) =>
          act(async () => {
            answer = null;
            resolve({ version });
          });
      });
    look = async () => ({
      jobs: [],
      counts: { failed: 0, cancelled: 0, ...counts },
      workers: [computer({ canCreateListings: true, note: null })],
    });
    vi.mocked(api).mockImplementation(((path: string) => {
      if (!path.startsWith("/admin/job-news")) return look();
      waits.push(path);
      return news();
    }) as typeof api);
  });

  it("waits at the shop for news instead of asking for the list on a timer", async () => {
    await showJobs();
    expect(waits).toEqual(["/admin/job-news?kind=listings"]);
    await answer!(7);
    await pass(180_000);
    expect(looks()).toBe(1);
    expect(waits.at(-1)).toBe("/admin/job-news?kind=listings&since=7&seconds=200&quiet=15");
  });

  it("shows a finished photo on the news, refreshes the drafts, and stops waiting when no work is left", async () => {
    await showJobs();
    await answer!(7);
    await pass(60_000);
    expect(onChanged).not.toHaveBeenCalled();
    counts = { queued: 0, running: 0, done: 1 };
    await answer!(8);
    await pass(0);
    expect(looks()).toBe(2);
    expect(onChanged).toHaveBeenCalledTimes(1);
    const asked = waits.length;
    await pass(400_000);
    expect(looks()).toBe(2);
    expect(waits).toHaveLength(asked);
  });

  it("waits for nothing when there is no work", async () => {
    counts = { queued: 0, running: 0, done: 0 };
    await showJobs();
    await pass(60_000);
    expect(waits).toEqual([]);
    expect(looks()).toBe(1);
  });

  it("looks every 15 seconds with an older shop server, which knows no such news", async () => {
    news = () => Promise.reject(Object.assign(new Error("kind must be one of: photos, descriptions."), { status: 400 }));
    await showJobs();
    await pass(14_000);
    expect(looks()).toBe(1);
    await pass(1_000);
    expect(looks()).toBe(2);
    await pass(45_000);
    expect(looks()).toBe(5);
  });

  it("looks every 30 seconds while the shop server cannot be reached, then waits for news again", async () => {
    const down = () => Promise.reject(Object.assign(new Error("offline"), { status: 0 }));
    const up = { news, look };
    await showJobs();
    news = look = down;
    await act(async () => vi.advanceTimersByTimeAsync(0));
    await answer!(7); // the next wait fails, and so does the look after it
    await pass(15_000);
    expect(screen.getByRole("alert").textContent).toMatch(/Can't reach the shop server/);
    const before = looks();
    await pass(60_000);
    expect(looks()).toBe(before + 2);
    ({ news, look } = up);
    await pass(30_000);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(waits.at(-1)).toBe("/admin/job-news?kind=listings");
    expect(answer).not.toBeNull();
  });
});

describe("the photo size", () => {
  const select = () => screen.getByLabelText<HTMLSelectElement>("Photo size");
  /** Opens the screen in a shop with this size, picks a photo, and leaves the options on screen. */
  const pickPhoto = async (shopSide?: PhotoSide | null) => {
    const { container } = render(<ListingUploads ctx={ctx(shopSide)} onChanged={() => {}} />);
    await pass(0);
    const files = [new File(["x"], "box.jpg", { type: "image/jpeg" })];
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files } });
    await pass(0);
  };
  /** The options sent with the photos. */
  const sent = async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Send 1 photo/ }));
    await pass(0);
    const call = vi.mocked(api).mock.calls.find(([path, init]) => path === "/admin/listing-jobs" && init?.method === "POST")!;
    return JSON.parse(String((call[1]!.body as FormData).get("options"))) as Record<string, unknown>;
  };

  it("is the shop's setting unless changed, and then nothing about it is sent", async () => {
    await pickPhoto(3072);
    expect(select().selectedOptions[0]!.text).toBe("Shop's setting (High, 3072 px)");
    expect([...select().options].map((o) => o.value)).toEqual(["", "2048", "3072", "4096"]);
    const options = await sent();
    expect(options).toMatchObject({ mode: "product", enlarge: true });
    expect(options).not.toHaveProperty("photoSide");
  });

  it("can be chosen for these photos, with what it costs", async () => {
    await pickPhoto();
    expect(select().selectedOptions[0]!.text).toBe("Shop's setting");
    expect(screen.queryByText(/MB a photo/)).toBeNull();
    expect(select().hasAttribute("aria-describedby")).toBe(false);
    fireEvent.change(select(), { target: { value: "4096" } });
    // the note describes the field; it is not part of its name
    expect(select().getAttribute("aria-describedby")).toBe(screen.getByText(/Up to 5 MB a photo/).id);
    expect(select().labels![0]!.textContent).toBe("Photo size");
    expect((await sent()).photoSide).toBe(4096);
  });

  it("can go back to the shop's setting", async () => {
    await pickPhoto(null);
    fireEvent.change(select(), { target: { value: "2048" } });
    fireEvent.change(select(), { target: { value: "" } });
    expect(await sent()).not.toHaveProperty("photoSide");
  });
});

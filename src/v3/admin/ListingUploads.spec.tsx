import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { ListingUploads } from "./ListingUploads";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
vi.mock("./inUse", () => ({ inUse: () => true }));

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
/** What the shop answers the next look with. */
let workers: object[];
let press: () => Promise<unknown>;
const pressed = () => vi.mocked(api).mock.calls.filter(([path]) => path === "/admin/listing-jobs/retry-search").length;
const looks = () => vi.mocked(api).mock.calls.filter(([path]) => path === "/admin/listing-jobs").length;

const show = async () => {
  render(<ListingUploads ctx={{ flash: vi.fn() } as unknown as Ctx} onChanged={() => {}} />);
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

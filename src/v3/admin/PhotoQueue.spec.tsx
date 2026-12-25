import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { ImprovePhotosDialog, PhotosScreen } from "./PhotoQueue";
import type { Ctx } from "./Screens";
import { MISSING_KEY } from "./transparentCandidates";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const MISSING = "/admin/product-backgrounds/transparent-candidates";
const none = { total: 0, items: [] };
const counts = { queued: 0, running: 0, done: 1, failed: 0, applied: 0, rejected: 0, cancelled: 0 };
const job = {
  id: "j1",
  productId: "p1",
  productName: "Miku",
  status: "done",
  before: "https://sq.example/before.jpg",
  after: "https://sq.example/after.jpg",
  cutout: null,
  flags: [],
  notes: [],
  seconds: 60,
  error: null,
  progress: null,
  step: null,
  startedAt: null,
};
const answers: Record<string, object> = {
  "/admin/photo-backgrounds": { backgrounds: [] },
  "/admin/photo-batches": { batches: [{ id: "b1", createdAt: "2026-12-20T18:00:00Z", scope: "main", options: {}, counts }], workers: [] },
  "/admin/photo-batches/b1": { batch: { jobs: [job] } },
  "/admin/photo-batches/photos/j1/apply": {},
  [MISSING]: { inProgress: 1, ready: none, turnedDown: none, drawn: none, bakedIn: none, otherFirstPhoto: none, notInSquare: none },
};
const reads = () => vi.mocked(api).mock.calls.filter(([path]) => path === MISSING).length;

const flash = vi.fn();
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  vi.mocked(api)
    .mockReset()
    .mockImplementation(async (path) => {
      if (!answers[path]) throw new Error(`Not expected here: ${path}`);
      return answers[path];
    });
  flash.mockReset();
});
afterEach(cleanup);

describe("the Photos screen", () => {
  it("reads the list of older photos again after a photo is used, not after a batch is only looked at", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PhotosScreen ctx={{ flash, reload: vi.fn() } as unknown as Ctx} />
      </QueryClientProvider>,
    );
    await screen.findByText("Older photos");
    await press("Check 1 new photo");
    await screen.findByRole("button", { name: "Use this photo" });
    await press("← All batches");
    await screen.findByText("Older photos");
    expect(reads()).toBe(1);

    await press("Check 1 new photo");
    await press("Use this photo");
    await waitFor(() => expect(flash).toHaveBeenCalledWith("Miku: new photo is now in use"));
    await press("← All batches");
    await waitFor(() => expect(reads()).toBe(2));
  });

  it("has the list of older photos read again after photos are sent from Products", async () => {
    const client = new QueryClient();
    client.setQueryData(MISSING_KEY, {});
    vi.mocked(api).mockResolvedValueOnce({ queued: 1, alreadyQueued: 0, skipped: [] });
    render(
      <QueryClientProvider client={client}>
        <ImprovePhotosDialog productIds={["p1"]} ctx={{ flash } as unknown as Ctx} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    await press("Send to the photo computer");
    await screen.findByText("1 photo sent to the photo computer.");
    expect(client.getQueryState(MISSING_KEY)?.isInvalidated).toBe(true);
  });
});

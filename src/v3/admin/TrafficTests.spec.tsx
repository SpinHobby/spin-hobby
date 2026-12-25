import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { api } from "../../lib/api";
import { TrafficTests } from "./TrafficTests";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const show = (...on: string[]) => {
  vi.spyOn(features, "isOn").mockImplementation((feature) => on.includes(feature));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TrafficTests />
    </QueryClientProvider>,
  );
};
const versions = (visits: number, addToCarts: number) =>
  ["a", "b"].map((version) => ({ version, visits, productViews: visits * 2, addToCarts, checkouts: 10 }));
const answer = (boxArt: object) => ({
  from: "2026-11-26",
  tests: [
    { test: "box_art", ...boxArt },
    { test: "banner_rotation", countingFrom: null, versions: versions(0, 0) },
  ],
});
/** The words of each line of a test's table, the header first. */
const lines = (name: string) =>
  within(screen.getByRole("table", { name }))
    .getAllByRole("row")
    .map((row) => [...row.children].map((cell) => cell.textContent));
const BOX_ART = "Box art behind the main photo";

beforeEach(() => {
  vi.mocked(api).mockReset();
});
afterEach(cleanup);

describe("Traffic tests on the dashboard", () => {
  it("shows nothing and asks for nothing while no test is on", () => {
    const { container } = show();
    expect(container.innerHTML).toBe("");
    expect(api).not.toHaveBeenCalled();
  });

  it("shows both versions of a test side by side, and only the tests that are on", async () => {
    vi.mocked(api).mockResolvedValue(answer({ countingFrom: "2026-12-20", versions: versions(2000, 150) }));
    show("testBoxArt");
    await screen.findByText(/Counted from/);
    expect(api).toHaveBeenCalledWith("/admin/analytics/tests?days=30");
    expect(lines(BOX_ART).map((line) => line[0])).toEqual(["Version", "Box art", "Shop background"]);
    expect(lines(BOX_ART)[1][3]).toBe("1507.5 per 100 visits");
    expect(screen.queryByText(/Too early to compare/)).toBeNull();
    expect(screen.queryByRole("table", { name: "Rotating banner" })).toBeNull();
    expect(screen.getByText(/Paid orders are\s+not split by version/)).toBeTruthy();
  });

  it("warns while the numbers are too small, and says when nothing is counted yet", async () => {
    vi.mocked(api).mockResolvedValue(answer({ countingFrom: "2026-11-01", versions: versions(40, 3) }));
    show("testBoxArt", "testBannerRotation");
    expect(await screen.findAllByText(/Too early to compare/)).toHaveLength(1);
    expect(screen.getAllByText(/Nothing counted yet/)).toHaveLength(1);
    expect(screen.queryByText(/Counted from/)).toBeNull();
  });

  it("asks for the days chosen", async () => {
    vi.mocked(api).mockResolvedValue(answer({ countingFrom: null, versions: versions(0, 0) }));
    show("testBoxArt");
    fireEvent.click(await screen.findByRole("radio", { name: "90 days" }));
    await screen.findByText(/Nothing counted yet/);
    expect(api).toHaveBeenLastCalledWith("/admin/analytics/tests?days=90");
  });

  it("says when the numbers could not be read", async () => {
    vi.mocked(api).mockRejectedValue(new Error("Offline"));
    show("testBoxArt");
    await screen.findByText(/Couldn't load the traffic tests/);
  });
});

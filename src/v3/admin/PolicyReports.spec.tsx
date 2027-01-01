import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { PolicyReports, type PolicySummary } from "./PolicyReports";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const SUMMARY: PolicySummary = {
  days: 7,
  countingFrom: "2027-01-01",
  verdict: { kind: "nothing", reason: "Clean: nothing was reported in the last 7 days.", clean: true },
  groups: [],
  unlisted: 0,
  paidOrders: { square: 2, paypal: 0 },
};
const GROUP: PolicySummary["groups"][number] = {
  directive: "script-src-elem",
  blocked: "https://evil.example/x.js",
  page: "/checkout",
  source: "",
  reportOnly: true,
  count: 1234,
  lastSeen: "2027-01-10T18:00:00Z",
  known: false,
  other: false,
};
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PolicyReports />
    </QueryClientProvider>,
  );
const ticks = () => screen.getAllByRole("listitem").map((li) => `${li.textContent}`);

beforeEach(() => void vi.mocked(api).mockReset());
afterEach(cleanup);

describe("Security policy reports in Settings", () => {
  it("says the week was clean, and ticks only what the numbers show", async () => {
    vi.mocked(api).mockResolvedValue(SUMMARY);
    show();
    expect(await screen.findByText("Clean: nothing was reported in the last 7 days.")).toBeTruthy();
    expect(api).toHaveBeenCalledWith("/admin/ops/csp?days=7");
    expect(screen.queryByRole("table")).toBeNull();
    expect(ticks()).toEqual([
      "✓Done: A clean week on the live site (the last 7 days)",
      "✓Done: A real card checkout (2 paid Square orders)",
      "○Not ticked: A PayPal checkout, if PayPal is on (none in these days yet)",
      "○Not ticked: A Google Pay or Apple Pay checkout, if the shop offers them (check by hand)",
      "○Not ticked: The home page playlist played (check by hand)",
      "○Not ticked: The photo tools used: the Gleamshelf editor and the barcode scanner (check by hand)",
    ]);
  });

  it("lists the reports as plain text, made-up ones too", async () => {
    const madeUp = { ...GROUP, blocked: '<img src=x onerror="alert(1)">', count: 1 };
    const rest = { ...GROUP, directive: "other", blocked: "", page: "", other: true, count: 9700 };
    vi.mocked(api).mockResolvedValue({
      ...SUMMARY,
      verdict: { kind: "look", reason: "Not clean: 3 kinds.", clean: false },
      groups: [GROUP, madeUp, rest, { ...GROUP, page: "/admin", known: true }],
      unlisted: 101,
    });
    const { container } = show();
    await screen.findByText("Not clean: 3 kinds.");
    expect(screen.getByText(/onerror/)).toBeTruthy();
    expect(container.querySelector("img, a")).toBeNull();
    expect(screen.getAllByText("1,234")).toHaveLength(2);
    expect(screen.getByText("Expected")).toBeTruthy();
    expect(screen.getByText("More kinds than are kept in one day")).toBeTruthy();
    expect(screen.getByText("And 101 more kinds, not listed.")).toBeTruthy();
    expect(ticks()[0]).toContain("Not ticked:");
  });

  it("is not there on a server that does not count them, and says so when it cannot load", async () => {
    vi.mocked(api).mockRejectedValue(Object.assign(new Error("Not found"), { status: 404 }));
    const { container } = show();
    await vi.waitFor(() => expect(api).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done, 20));
    expect(container.innerHTML).toBe("");
    cleanup();
    vi.mocked(api).mockRejectedValue(new Error("down"));
    show();
    expect(await screen.findByText(/Couldn't load the reports/)).toBeTruthy();
  });
});

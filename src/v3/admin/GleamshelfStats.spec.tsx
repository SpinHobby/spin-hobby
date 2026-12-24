import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { GleamshelfStats } from "./GleamshelfStats";

const auth = vi.hoisted(() => ({ role: "owner" }));
vi.mock("../../lib/api", () => ({ api: vi.fn() }));
vi.mock("../hooks", () => ({ useAuth: () => ({ user: { role: auth.role } }) }));

const cohort = (productsAdded: number) => ({
  productsAdded,
  productsSold: 0,
  units: 0,
  revenueCents: 0,
  medianDaysToFirstSale: null,
});
/** Made-up numbers in which the drafts received say which window they are for: 130, 190 or 1365. */
const statsFor = (days: number) => ({
  received: days === 365 ? 1365 : 100 + days,
  added: 5,
  restocked: 0,
  rejected: 0,
  waiting: 0,
  oldestWaitingDays: null,
  reviewed: 5,
  unedited: 5,
  changes: { title: 0, description: 0, series: 0, category: 0, photos: 0 },
  priced: 0,
  priceInMarket: 0,
  medianHoursToDecide: null,
  photos: { finished: 0, used: 0, failed: 0, medianSeconds: null },
  weeks: [{ week: "2026-12-21", received: 1, added: 1 }],
  ...(auth.role === "owner" && {
    sales: {
      note: "",
      window: cohort(days),
      allTime: cohort(999),
      revenueInWindow: { gleamshelfCents: 0, onlineCents: 0, share: null },
    },
  }),
});

/** How the fake server answers each window; a test replaces one to hold it back or make it fail. */
let answers: Record<string, () => Promise<unknown>>;
const statsCalls = () =>
  vi
    .mocked(api)
    .mock.calls.map(([path]) => path)
    .filter((path) => path.startsWith("/admin/imports/stats"));
const writeText = vi.fn(async (_text: string) => {});

const show = (client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })) => {
  render(
    <QueryClientProvider client={client}>
      <GleamshelfStats />
    </QueryClientProvider>,
  );
  return client;
};
const choose = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
const card = () => screen.getByRole("radiogroup", { name: "Gleamshelf window" }).closest("section")!;
const copyButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Copy for the application" });

beforeEach(() => {
  auth.role = "owner";
  answers = {};
  vi.mocked(api)
    .mockReset()
    .mockImplementation(async (path) => {
      if (!path.startsWith("/admin/imports/stats")) return [];
      const days = path.split("days=")[1];
      return answers[days] ? answers[days]() : statsFor(Number(days));
    });
  writeText.mockClear();
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("The window of the Gleamshelf card on the dashboard", () => {
  it("starts at 30 days", async () => {
    show();
    await screen.findByText("130");
    within(card()).getByText("Gleamshelf, last 30 days");
    expect(screen.getByRole("radio", { name: "30 days" }).getAttribute("aria-checked")).toBe("true");
    expect(statsCalls()).toEqual(["/admin/imports/stats?days=30"]);
  });

  it.each([
    ["90", "190"],
    ["365", "1365"],
  ])("shows and copies %s days when chosen, and leaves the weekly chart at 8 weeks", async (days, received) => {
    show();
    await screen.findByText("130");
    choose(`${days} days`);
    await screen.findByText(received);
    expect(statsCalls()).toEqual(["/admin/imports/stats?days=30", `/admin/imports/stats?days=${days}`]);
    within(card()).getByText(`Gleamshelf, last ${days} days`);
    within(card()).getByText(`(last ${days} days · all time)`);
    within(card()).getByText(`Share of online revenue, last ${days} days`);
    expect(card().textContent).not.toContain("last 30 days");
    expect(card().textContent).toContain("Last 8 weeks");

    fireEvent.click(copyButton());
    await screen.findByText("Copied");
    const text = writeText.mock.calls[0][0];
    expect(text).toContain(`Last ${days} days: ${days} products listed`);
    expect(text).toContain(`in the last ${days} days`);
    expect(text).not.toContain("30 days");
  });

  it("shows no numbers and copies nothing until the chosen window has loaded, whichever answer comes first", async () => {
    const held: Record<string, (value: unknown) => void> = {};
    for (const days of ["90", "365"]) answers[days] = () => new Promise((resolve) => (held[days] = resolve));
    show();
    await waitFor(() => expect(copyButton().disabled).toBe(false));

    choose("90 days");
    within(card()).getByText("Gleamshelf, last 90 days");
    within(card()).getByText("Loading…");
    expect(screen.queryByText("130")).toBeNull();
    expect(copyButton().disabled).toBe(true);

    choose("365 days");
    await waitFor(() => expect(held["365"]).toBeDefined());
    held["365"](statsFor(365));
    await screen.findByText("1365");
    held["90"](statsFor(90));
    await new Promise((settled) => setTimeout(settled));
    within(card()).getByText("Gleamshelf, last 365 days");
    within(card()).getByText("1365");
    expect(screen.queryByText("190")).toBeNull();
    expect(copyButton().disabled).toBe(false);
  });

  it("does not say Copied about a window that was not copied", async () => {
    show();
    await waitFor(() => expect(copyButton().disabled).toBe(false));
    fireEvent.click(copyButton());
    await screen.findByText("Copied");
    choose("90 days");
    expect(screen.queryByText("Copied")).toBeNull();
  });

  it("says when the chosen window could not be read, without the old numbers, and lets another be chosen", async () => {
    answers["90"] = () => Promise.reject(new Error("Offline"));
    show();
    await screen.findByText("130");
    choose("90 days");
    expect((await screen.findByRole("alert")).textContent).toContain("could not be loaded: Offline");
    within(card()).getByText("Gleamshelf, last 90 days");
    expect(screen.queryByText("130")).toBeNull();
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(copyButton().disabled).toBe(true);
    screen.getByText("Gleamshelf sign-ups");

    choose("30 days");
    await screen.findByText("130");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps only the owner's cards, with the copy button, when the first read fails", async () => {
    answers["30"] = () => Promise.reject(new Error("Not found"));
    show();
    await waitFor(() => expect(screen.queryByRole("radiogroup")).toBeNull());
    screen.getByText("Gleamshelf sign-ups");
    await waitFor(() => expect(copyButton().disabled).toBe(false));
  });

  it("does not show staff the sales an owner loaded in the same browser", async () => {
    const client = show();
    await screen.findByText("Sales of Gleamshelf-made products");
    cleanup();
    auth.role = "staff";
    show(client);
    await screen.findByText("130");
    expect(screen.queryByText("Sales of Gleamshelf-made products")).toBeNull();
    expect(statsCalls()).toHaveLength(2);
  });
});

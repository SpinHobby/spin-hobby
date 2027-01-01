import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import { SignupsCard } from "./GleamshelfTraction";
import { SIGNUPS_KEY, applicationText, type Signup } from "./tractionText";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

function signup(over: Partial<Signup> = {}): Signup {
  return {
    id: "id-1",
    email: "owner@corner-cards.example",
    shopName: "Corner Cards",
    sells: "Trading cards",
    computer: "both",
    news: true,
    consentedAt: "2026-12-20T18:00:00.000Z",
    createdAt: "2026-12-01T18:00:00.000Z",
    ...over,
  };
}

/** The API's list, which the fake server below changes as the real one would. */
let list: Signup[];
/** The next stop or delete fails with this. */
let refusal: string | null;
const calls = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([, init]) => init?.method)
    .map(([path, init]) => `${init?.method} ${path}`);

function Dashboard() {
  const q = useQuery({ queryKey: SIGNUPS_KEY, queryFn: () => api<Signup[]>("/gleamshelf/signups"), retry: false });
  return <SignupsCard signups={q.data ?? null} error={errorMessage(q.error)} />;
}
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Dashboard />
    </QueryClientProvider>,
  );

beforeEach(() => {
  list = [signup(), signup({ id: "id-2", email: "download@only.example", news: false })];
  refusal = null;
  vi.mocked(api).mockImplementation(async (path, init) => {
    if (!init?.method) return list;
    if (refusal) throw new Error(refusal);
    const id = path.split("/")[3];
    list = init.method === "DELETE" ? list.filter((s) => s.id !== id) : list.map((s) => (s.id === id ? { ...s, news: false } : s));
    return {};
  });
});
afterEach(cleanup);

describe("Gleamshelf sign-ups on the dashboard", () => {
  it("lists each person, and offers Stop news only to those who get it", async () => {
    show();
    const rows = within(await screen.findByRole("list", { name: "Sign-ups" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("Corner Cards · Trading cards · Mac and Windows");
    expect(rows[0].textContent).toContain("Dec 20, 2026 · wants news");
    within(rows[0]).getByRole("button", { name: "Stop news for owner@corner-cards.example" });
    expect(within(rows[1]).queryByText("Stop news")).toBeNull();
    within(rows[1]).getByRole("button", { name: "Delete download@only.example" });
  });

  it("shows how each person heard about Gleamshelf when they said, with one line of totals, also in the copied text", async () => {
    const answers = ["search", "friend", null, "friend", "a_new_answer", "shop_or_event", "social", "marketplace_group", "other"];
    list = answers.map((heardFrom, i) => signup({ id: `id-${i}`, email: `shop${i}@example.com`, heardFrom }));
    show();
    const rows = within(await screen.findByRole("list", { name: "Sign-ups" })).getAllByRole("listitem");
    expect(rows[0].textContent).toContain("Dec 20, 2026 · wants news · heard: Search");
    expect(rows[1].textContent).toContain("heard: From a friend");
    expect(rows[2].textContent).not.toContain("heard");
    // an answer added to the form later than to this page
    expect(rows[4].textContent).toContain("heard: a_new_answer");
    const totals =
      "From a friend 2, Search 1, a_new_answer 1, At a shop or event 1, Social media 1, A marketplace or sellers' group 1, Somewhere else 1, Not said 1";
    screen.getByText(`How they heard about Gleamshelf: ${totals}`);
    const copied = applicationText({ windowDays: 30, sales: null, usage: null, signups: list });
    expect(copied.split("\n").pop()).toBe(`How they heard about Gleamshelf: ${totals}.`);
  });

  it("says nothing about how they heard with an API that does not send it", async () => {
    show();
    await screen.findByRole("list", { name: "Sign-ups" });
    expect(screen.queryByText(/heard/)).toBeNull();
    expect(applicationText({ windowDays: 30, sales: null, usage: null, signups: list })).not.toMatch(/heard|Not said/);
  });

  it("counts those who have not said, also before anyone has answered", async () => {
    list = list.map((s) => ({ ...s, heardFrom: null }));
    show();
    await screen.findByText("How they heard about Gleamshelf: Not said 2");
    expect(applicationText({ windowDays: 30, sales: null, usage: null, signups: list })).toContain(
      "How they heard about Gleamshelf: Not said 2.",
    );
  });

  it("stops news for one person and shows it", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Stop news for owner@corner-cards.example" }));
    await waitFor(() => expect(screen.queryByText("Stop news")).toBeNull());
    expect(calls()).toEqual(["POST /gleamshelf/signups/id-1/stop-news"]);
    screen.getByText("owner@corner-cards.example");
  });

  it("asks before deleting, deletes nothing on Cancel, and takes the person out of the list and the total on yes", async () => {
    show();
    const deleteFirst = async () => fireEvent.click(await screen.findByRole("button", { name: "Delete owner@corner-cards.example" }));
    await deleteFirst();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls()).toEqual([]);

    await deleteFirst();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete sign-up" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls()).toEqual(["DELETE /gleamshelf/signups/id-1"]);
    expect(screen.queryByText("owner@corner-cards.example")).toBeNull();
    expect(screen.getByText("In total").parentElement?.textContent).toBe("In total1");
  });

  it("says so when either action fails, and keeps the person in the list", async () => {
    refusal = "The server is busy.";
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Stop news for owner@corner-cards.example" }));
    await screen.findByText("News was not stopped for owner@corner-cards.example: The server is busy.");
    fireEvent.click(screen.getByRole("button", { name: "Delete owner@corner-cards.example" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete sign-up" }));
    await screen.findByText("owner@corner-cards.example was not deleted: The server is busy.");
    screen.getByText("owner@corner-cards.example");
  });

  it("shows a failed read as an error, not as nobody having signed up", async () => {
    vi.mocked(api).mockRejectedValue(new Error("Offline"));
    show();
    await screen.findByText("The sign-ups could not be loaded: Offline");
    expect(screen.queryByText(/No one has signed up/)).toBeNull();
  });

  it("shows ten at a time", async () => {
    list = Array.from({ length: 12 }, (_, i) => signup({ id: `id-${i}`, email: `shop${i}@example.com` }));
    show();
    const rows = () => screen.getAllByRole("listitem").length;
    fireEvent.click(await screen.findByRole("button", { name: "Show more (2 left)" }));
    expect(rows()).toBe(12);
    expect(screen.queryByText(/Show more/)).toBeNull();
  });
});

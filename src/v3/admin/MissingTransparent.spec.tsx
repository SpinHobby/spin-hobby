import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { MissingTransparent, type Missing } from "./MissingTransparent";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const group = (prefix: string, n: number, total = n) => ({
  total,
  items: Array.from({ length: n }, (_, i) => ({
    itemId: `${prefix}${i}`,
    name: `${prefix} item ${i}`,
    photoUrl: `https://sq.example/${prefix}${i}.jpg`,
  })),
});
const nothing: Missing = {
  inProgress: 0,
  ready: group("ready", 0),
  turnedDown: group("no", 0),
  drawn: group("drawn", 0),
  bakedIn: group("baked", 0),
  otherFirstPhoto: group("other", 0),
  notInSquare: group("ours", 0),
};

/** The server's list, and what it answers to each batch sent (an Error is a refusal). */
let missing: Missing;
let answer: (productIds: string[]) => object | Error;
interface SentBody {
  productIds: string[];
  scope: string;
  options: object;
}
const batches = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([path]) => path === "/admin/photo-batches")
    .map(([, init]) => JSON.parse(init!.body as string) as SentBody);

const onSent = vi.fn();
const flash = vi.fn();
const show = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MissingTransparent ctx={{ flash } as unknown as Ctx} onSent={onSent} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Show them" }));
};
const ticks = (table: string) =>
  within(screen.getByRole("table", { name: table }))
    .getAllByRole("checkbox", { name: "Tick this row" })
    .map((box) => (box as HTMLInputElement).checked);
const send = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  missing = nothing;
  answer = (ids) => ({ queued: ids.length, alreadyQueued: 0, skipped: [] });
  vi.mocked(api)
    .mockReset()
    .mockImplementation(async (path, init) => {
      if (path !== "/admin/photo-batches") return missing;
      const got = answer((JSON.parse(init!.body as string) as SentBody).productIds);
      if (got instanceof Error) throw got;
      return got;
    });
  onSent.mockReset();
  flash.mockReset();
});
afterEach(cleanup);

describe("the products not on the shop background yet", () => {
  it("sends 250 ticked products as three batches, each of the main photo only and never drawn", async () => {
    missing = { ...nothing, ready: group("ready", 250) };
    await show();
    send("Send 250 products to the photo computer");
    await screen.findByText("250 photos sent to the photo computer.");
    expect(batches().map((b) => b.productIds.length)).toEqual([100, 100, 50]);
    expect(new Set(batches().flatMap((b) => b.productIds)).size).toBe(250);
    for (const b of batches()) {
      expect(b.scope).toBe("main");
      expect(b.options).toEqual({ mode: "product", stickers: true, enlarge: true, look: true, clean: false });
    }
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it("goes on after a group that fails, says so, and keeps that group ticked", async () => {
    missing = { ...nothing, ready: group("ready", 250) };
    answer = (ids) => {
      if (ids.includes("ready100")) return new Error("Square is not answering.");
      missing = { ...missing, ready: { total: 100, items: missing.ready.items.filter((i) => !ids.includes(i.itemId)) } };
      return { queued: ids.length - 1, alreadyQueued: 0, skipped: [{ name: `${ids[0]} item`, reason: "it has no photos" }] };
    };
    await show();
    send("Send 250 products to the photo computer");
    expect((await screen.findByRole("alert")).textContent).toContain("A group of 100 products was not sent: Square is not answering.");
    screen.getByText("148 photos sent to the photo computer.");
    screen.getByText("2 products left out: it has no photos");
    expect(batches()).toHaveLength(3);
    // the list is read again: only the group that failed is left, ready to send
    await screen.findByRole("button", { name: "Send 100 products to the photo computer" });
  });

  it("leaves turned-down and drawn photos unticked until someone ticks them", async () => {
    missing = { ...nothing, ready: group("ready", 2), turnedDown: group("no", 1), drawn: group("drawn", 1) };
    await show();
    expect(ticks("Not on the shop background yet")).toEqual([true, true]);
    expect(ticks("Turned down before")).toEqual([false]);
    expect(ticks("Already a clean product photo")).toEqual([false]);

    const box = (table: string) =>
      within(screen.getByRole("table", { name: table })).getAllByRole("checkbox", { name: "Tick this row" })[0]!;
    fireEvent.click(box("Turned down before"));
    fireEvent.click(box("Not on the shop background yet"));
    fireEvent.click(screen.getByRole("checkbox", { name: /livelier colours/ }));
    send("Send 2 products to the photo computer");
    await waitFor(() => expect(batches()).toHaveLength(1));
    expect(batches()[0]).toMatchObject({ productIds: ["ready1", "no0"], options: { look: false, enlarge: true, clean: false } });
    // sent products go back to how their kind starts; the one unticked by hand stays unticked
    await screen.findByRole("button", { name: "Send 1 product to the photo computer" });
    expect(ticks("Turned down before")).toEqual([false]);
    expect(ticks("Not on the shop background yet")).toEqual([false, true]);
  });

  it("counts and names what this run cannot help, and never sends it", async () => {
    missing = { ...nothing, bakedIn: group("baked", 1), otherFirstPhoto: group("other", 1), notInSquare: group("ours", 2, 5) };
    await show();
    screen.getByText("The main photo of 7 products is not on the shop background yet.");
    screen.getByText(/^1 product left out: cut out already/);
    screen.getByText(/^1 product left out: their first photo in Square is not on the website/);
    const ours = screen.getByText(/^5 products left out: their photos are kept in our own database/).closest("details")!;
    expect(
      within(ours)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["ours item 0", "ours item 1", "and 3 more"]);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
  });

  it("says how many are shown when the list is cut short, and how to bring an old photo back", async () => {
    missing = { ...nothing, inProgress: 1, ready: group("ready", 3, 1200) };
    await show();
    screen.getByText(/^The first 3 of 1200 are shown/);
    expect(document.body.textContent).toContain("1 more has a photo waiting");
    expect(document.body.textContent).toContain("The old photo is kept: to bring it back, open the product in Products");
  });

  it("does not read the whole list again on coming back to the window or the screen", async () => {
    missing = { ...nothing, ready: group("ready", 2) };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const screenOf = () => (
      <QueryClientProvider client={client}>
        <MissingTransparent ctx={{ flash } as unknown as Ctx} onSent={onSent} />
      </QueryClientProvider>
    );
    const { unmount } = render(screenOf());
    await screen.findByRole("button", { name: "Show them" });
    try {
      await act(async () => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    } finally {
      focusManager.setFocused(undefined);
    }
    unmount();
    render(screenOf());
    await screen.findByRole("button", { name: "Show them" });
    expect(api).toHaveBeenCalledTimes(1);
  });
});

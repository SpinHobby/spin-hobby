import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { api } from "../../lib/api";
import { RequestsScreen } from "./Requests";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", async (original) => ({ ...(await original<object>()), api: vi.fn() }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const ITEM = {
  productId: "p1",
  name: "Sold Figure",
  image: null,
  status: "sold",
  count: 10,
  latestAt: "2026-12-20T18:00:00Z",
  requests: [],
};

/** Answers everyone waiting for the item and returns the message that follows the server's `answer`. */
const reply = async (answer: object) => {
  vi.mocked(api).mockImplementation((path) => Promise.resolve(String(path).endsWith("/answer") ? answer : { items: [ITEM] }));
  const flash = vi.fn();
  render(<RequestsScreen ctx={{ flash, data: { products: [] } } as unknown as Ctx} />);
  fireEvent.click(await screen.findByRole("button", { name: "Could not find it" }));
  await waitFor(() => expect(flash).toHaveBeenCalledOnce());
  return flash.mock.calls[0][0];
};

const asked = {
  productId: "old",
  name: "Sold figure",
  image: null,
  status: "out",
  count: 2,
  latestAt: "2026-12-01T18:00:00.000Z",
  requests: [],
};
const listing = (id: string, name: string) => ({ id, name, images: [] });
/** What the shop's search answers, by the text typed. */
let search: (q: string) => Promise<{ items: unknown[] }>;
const searches = () =>
  vi
    .mocked(api)
    .mock.calls.map(([path]) => String(path))
    .filter((path) => path.startsWith("/products?"));

beforeEach(() => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.mocked(api).mockImplementation((async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") return { sent: 2 };
    if (path.startsWith("/products?")) return search(new URLSearchParams(path.split("?")[1]).get("q")!);
    return { items: [asked] };
  }) as typeof api);
});
afterEach(() => {
  cleanup();
  vi.mocked(api).mockReset();
  vi.restoreAllMocks();
});

const show = async () => {
  render(<RequestsScreen ctx={{ data: { products: [] }, flash: vi.fn() } as unknown as Ctx} />);
  await screen.findByText("Sold figure");
};
const find = (text: string) => fireEvent.change(screen.getByLabelText("Find a listing in stock"), { target: { value: text } });
const weHaveOne = () => screen.getByRole<HTMLButtonElement>("button", { name: /^We have one/ });

describe("answering a request with another listing", () => {
  it("finds any product that can be bought now, and sends the one picked", async () => {
    search = async () => ({ items: [listing("old", "Sold figure again"), listing("new", "Ordinary figure")] });
    await show();
    expect(weHaveOne().disabled).toBe(true);
    find("figure & more");
    expect(screen.getByText("Searching…")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Ordinary figure" }));
    expect(searches()).toEqual(["/products?q=figure%20%26%20more&status=in,low,pre&limit=7"]);
    expect(weHaveOne().disabled).toBe(false);
    fireEvent.click(weHaveOne());
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/admin/requests/old/answer", {
        method: "POST",
        body: JSON.stringify({ found: true, message: null, buyProductId: "new" }),
      }),
    );
  });

  it("does not offer the item that was asked for", async () => {
    search = async () => ({ items: [listing("old", "Sold figure again")] });
    await show();
    find("sold");
    await screen.findByText("No listing in stock matches.");
    expect(screen.queryByRole("button", { name: "Sold figure again" })).toBeNull();
  });

  it("ignores a slow answer to text that has changed since", async () => {
    let answerFirst!: (r: { items: unknown[] }) => void;
    search = (q) =>
      q === "miku" ? new Promise((resolve) => (answerFirst = resolve)) : Promise.resolve({ items: [listing("rem", "Rem figure")] });
    await show();
    find("miku");
    await waitFor(() => expect(searches()).toHaveLength(1));
    find("rem");
    await screen.findByRole("button", { name: "Rem figure" });
    answerFirst({ items: [listing("miku", "Miku figure")] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("button", { name: "Miku figure" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rem figure" })).toBeTruthy();
  });

  it("says the search did not work, rather than that nothing matches", async () => {
    search = async () => Promise.reject(new Error("down"));
    await show();
    find("figure");
    await screen.findByText(/The search did not work/);
    expect(screen.queryByText("No listing in stock matches.")).toBeNull();
  });
});

describe("keeping the item for one of the shoppers (ITEM_HOLDS on the server)", () => {
  const people = [
    { id: "r1", email: "ana@example.com", note: null, createdAt: "2026-12-01T18:00:00.000Z" },
    { id: "r2", email: "ben@example.com", note: null, createdAt: "2026-12-02T18:00:00.000Z" },
  ];
  const hold = { id: "h1", productId: "new", name: "Ordinary figure", email: "ana@example.com", until: "2027-01-08T20:00:00.000Z" };
  const open = async (holds: object[] | undefined, kept: object | null = { until: "2027-01-08T20:00:00.000Z" }) => {
    vi.mocked(api).mockImplementation((async (_path: string, init?: RequestInit) =>
      init?.method === "POST"
        ? { sent: 2, failed: 0, unsure: 0, kept }
        : { items: [{ ...asked, status: "in", requests: people }], ...(holds ? { holds } : {}) }) as typeof api);
    const flash = vi.fn();
    render(<RequestsScreen ctx={{ data: { products: [] }, flash } as unknown as Ctx} />);
    await screen.findByText("Sold figure");
    return flash;
  };
  const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const sent = () => JSON.parse(String(vi.mocked(api).mock.calls.find(([, init]) => init?.method === "POST")?.[1]?.body));

  it("offers nothing with a server that keeps nothing, or with the feature off", async () => {
    await open(undefined);
    expect(screen.queryByLabelText("Keep one for")).toBeNull();
    cleanup();
    vi.spyOn(features, "isOn").mockReturnValue(false);
    await open([{ ...hold, state: "kept" }]);
    expect(screen.queryByLabelText("Keep one for")).toBeNull();
    expect(screen.queryByText("Kept for a shopper")).toBeNull();
  });

  it("starts with nobody, asks for the days, and sends both", async () => {
    const flash = await open([]);
    expect(screen.getByLabelText<HTMLSelectElement>("Keep one for").value).toBe("");
    expect(screen.queryByLabelText("For how long")).toBeNull();
    pick("Keep one for", "r2");
    expect(screen.getByLabelText<HTMLSelectElement>("For how long").value).toBe("");
    expect(weHaveOne().disabled).toBe(true);
    pick("For how long", "3");
    fireEvent.click(weHaveOne());
    await waitFor(() => expect(flash).toHaveBeenCalledOnce());
    expect(window.confirm).toHaveBeenCalledWith("Email 2 shoppers that you have one? One is kept for ben@example.com for 3 days.");
    expect(sent()).toEqual({ found: true, message: null, buyProductId: null, holdRequestId: "r2", holdDays: 3 });
    expect(flash.mock.calls[0][0]).toMatch(/^Emailed 2 shoppers · kept until Jan 8/);
  });

  it("sends nothing new when nobody is picked, or when it was not found", async () => {
    await open([]);
    fireEvent.click(weHaveOne());
    await waitFor(() => expect(sent()).toEqual({ found: true, message: null, buyProductId: null }));
    cleanup();
    vi.mocked(api).mockReset();
    await open([]);
    pick("Keep one for", "r1");
    pick("For how long", "3");
    fireEvent.click(screen.getByRole("button", { name: "Could not find it" }));
    await waitFor(() => expect(sent()).toEqual({ found: false, message: null, buyProductId: null }));
  });

  it("says when the email was refused, so nothing is kept", async () => {
    const flash = await open([], null);
    pick("Keep one for", "r1");
    pick("For how long", "1");
    fireEvent.click(weHaveOne());
    await waitFor(() => expect(flash.mock.calls[0][0]).toContain("nothing is kept: that email was not sent"));
  });

  it("lists what is kept, says when it is broken, and can stop keeping it", async () => {
    await open([{ ...hold, state: "broken" }]);
    expect(screen.getByRole("alert").textContent).toContain("None left for this shopper");
    fireEvent.click(screen.getByRole("button", { name: "Stop keeping it" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/admin/requests/holds/h1/release", { method: "POST" }));
  });
});

describe("answering a request for a sold item", () => {
  it("says how many shoppers were emailed, also with an older server that counts nothing else", async () => {
    expect(await reply({ sent: 1, failed: 0, unsure: 0 })).toBe("Emailed 1 shopper");
    cleanup();
    expect(await reply({ sent: 8 })).toBe("Emailed 8 shoppers");
  });

  it("says which emails did not go out, or may not have arrived", async () => {
    expect(await reply({ sent: 8, failed: 1, unsure: 1 })).toBe("Emailed 8 shoppers · 1 not sent, still waiting · 1 may not have arrived");
  });
});

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import * as features from "../../features";
import { DEFAULT_SETTINGS } from "./data";
import { ImportsScreen } from "./Imports";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const ctx = { data: { categories: [], settings: DEFAULT_SETTINGS }, flash: vi.fn(), reload: vi.fn(), go: vi.fn() } as unknown as Ctx;

/** Opens Imports with one draft whose lookup says `detail`, and gives its price box. */
async function openDraft(detail: string, more: Record<string, unknown> = {}) {
  const draft = {
    id: "draft-1",
    status: "draft",
    title: "Boxed figure",
    description: null,
    category: null,
    series: null,
    imageUrl: "/studio.png",
    productId: null,
    rejectReason: null,
    createdAt: "2026-12-20T18:00:00.000Z",
    details: { lookup: { state: "off", read: null, detail }, ...more },
  };
  vi.mocked(api).mockImplementation((async (path: string) => {
    if (path.startsWith("/admin/imports?")) return { imports: [draft], counts: { draft: 1, added: 0, rejected: 0 } };
    if (path.startsWith("/admin/imports/changes")) return new Promise(() => {});
    if (path === "/admin/photo-backgrounds") return { backgrounds: [] };
    if (path === "/admin/series") return { series: [] };
    return {};
  }) as typeof api);
  render(<ImportsScreen ctx={ctx} />);
  return (await screen.findByLabelText(/^Price \(CAD\)/)) as HTMLInputElement;
}
/** The price sent when the draft was added, in cents. */
const addedPrice = () => {
  const call = vi.mocked(api).mock.calls.find(([path]) => path === "/admin/imports/draft-1/add");
  return call && (JSON.parse(String(call[1]?.body)) as { priceCents: number }).priceCents;
};
const pressAdd = () => fireEvent.click(screen.getByRole("button", { name: "Add to the shop" }));

const TAGGED = "The web lookup was off. Price tag on the box: $40.00.";
const FROM_TAG = /read from the price tag on the box/;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(api).mockReset();
});

describe("a draft's price", () => {
  it("starts as the one on the shop's price tag, says so, and is added as it stands", async () => {
    const price = await openDraft(TAGGED);
    expect(price.value).toBe("40.00");
    expect(price.getAttribute("aria-describedby")).toBe(screen.getByText(FROM_TAG).id);
    pressAdd();
    await waitFor(() => expect(addedPrice()).toBe(4000));
  });

  it("is the one in the box when a person changes it", async () => {
    const price = await openDraft(TAGGED);
    fireEvent.change(price, { target: { value: "55" } });
    pressAdd();
    await waitFor(() => expect(addedPrice()).toBe(5500));
  });

  it("can be cleared, and is then asked for", async () => {
    const price = await openDraft(TAGGED);
    fireEvent.change(price, { target: { value: "" } });
    pressAdd();
    expect(screen.getByText("Enter a price")).toBeTruthy();
    expect(addedPrice()).toBeUndefined();
  });

  it("starts empty when no tag was read", async () => {
    const price = await openDraft("The web lookup was off.");
    expect(price.value).toBe("");
    expect(screen.queryByText(FROM_TAG)).toBeNull();
  });
});

describe("a draft's stock", () => {
  it("is asked for when the box is empty, never added as unlimited; 0 is a number", async () => {
    await openDraft(TAGGED);
    const stock = screen.getByLabelText(/^In stock/);
    const added = () =>
      vi
        .mocked(api)
        .mock.calls.filter(([path]) => path === "/admin/imports/draft-1/add")
        .map(([, init]) => (JSON.parse(String(init?.body)) as { stockCount: number | null }).stockCount);
    fireEvent.change(stock, { target: { value: " " } });
    pressAdd();
    expect(added()).toEqual([]);
    expect(screen.getByText("Type how many you have")).toBeTruthy();
    fireEvent.change(stock, { target: { value: "0" } });
    pressAdd();
    await waitFor(() => expect(added()).toEqual([0]));
  });
});

describe("a draft's conditions", () => {
  const flag = (on: boolean) => vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "productCondition" && on);
  const item = () => screen.queryByLabelText(/^Condition/) as HTMLSelectElement | null;
  const box = () => screen.queryByLabelText(/^Box condition/) as HTMLSelectElement | null;
  const added = () => {
    const call = vi.mocked(api).mock.calls.find(([path]) => path === "/admin/imports/draft-1/add");
    return call && (JSON.parse(String(call[1]?.body)) as { condition: string | null; boxCondition: string | null });
  };

  it("start as Gleamshelf said them, and staff can change them", async () => {
    flag(true);
    await openDraft(TAGGED, { condition: "used", boxCondition: "no_box" });
    expect(item()!.value).toBe("used");
    expect(box()!.value).toBe("no_box");
    expect(screen.queryByText(/Gleamshelf says/)).toBeNull();
    fireEvent.change(item()!, { target: { value: "like_new" } });
    pressAdd();
    await waitFor(() => expect(added()).toMatchObject({ condition: "like_new", boxCondition: "no_box" }));
  });

  it("show a word the shop has no value for beside an empty choice, until staff choose", async () => {
    flag(true);
    await openDraft(TAGGED, { condition: "Opened", boxCondition: "Minor wear" });
    expect(item()!.value).toBe("");
    expect(box()!.value).toBe("");
    expect(screen.getByText("Gleamshelf says: Opened")).toBeTruthy();
    expect(screen.getByText("Gleamshelf says: Minor wear")).toBeTruthy();
    fireEvent.change(box()!, { target: { value: "opened" } });
    expect(screen.queryByText("Gleamshelf says: Minor wear")).toBeNull();
    pressAdd();
    await waitFor(() => expect(added()).toMatchObject({ condition: null, boxCondition: "opened" }));
  });

  it("are not shown and not added while the fields are off", async () => {
    flag(false);
    await openDraft(TAGGED, { condition: "used", boxCondition: "no_box" });
    expect(item()).toBeNull();
    expect(box()).toBeNull();
    pressAdd();
    await waitFor(() => expect(added()).toMatchObject({ condition: null, boxCondition: null }));
  });
});

describe("the lists", () => {
  /** A draft as the server lists it: every field the card reads, and none it does not. */
  const FULL = {
    id: "draft-1",
    status: "draft",
    title: "Rem Figure",
    description: "A prize figure of Rem.",
    category: null,
    categoryId: null,
    suggestedCategory: { name: "Prize things", parentId: null },
    series: "Re:Zero",
    imageUrl: "/studio.png",
    cutoutUrl: null,
    photos: [
      { key: "clean", url: "/clean.png", edited: true },
      { key: "official", url: "https://assets.1kuji.com/a.jpg", edited: false },
    ],
    productId: null,
    rejectReason: null,
    createdAt: "2026-12-20T18:00:00.000Z",
    receivedAt: "2026-12-20T18:00:00.000Z",
    decidedAt: null,
    matches: [{ id: "P1", name: "Rem Parade Figure", stockCount: 2, imageUrl: null, hidden: true, score: 0.8 }],
    details: {
      flags: ["the product match is weak"],
      unsupported: ["size"],
      sources: ["https://www.shop.example/p/1"],
      lookup: { state: "found", read: "Rem, Relax Time", detail: TAGGED },
      market: {
        low: 38,
        median: 40,
        high: 42,
        count: 3,
        canadian: 1,
        rate: 1.4,
        rateIsEstimate: false,
        note: "Asking prices only.",
        listings: [
          {
            title: "Rem prize",
            url: "https://a.example/1",
            site: "a.example",
            price: 30,
            currency: "USD",
            cad: 42,
            condition: "used",
            canadian: false,
          },
        ],
      },
      official: { imageUrl: "https://assets.1kuji.com/a.jpg", pageUrl: "https://1kuji.com/products/a", site: "1kuji.com" },
      quality: { cutout: 0.9, cutoutReasons: ["soft edge"], original: 0.8 },
      health: { score: 81, level: "fair", fixes: ["Add the size."] },
      maker: "Banpresto",
      line: "Relax Time",
      productType: "Prize Figure",
      altText: "Rem figure in a blue dress",
      cleanFrom: "maker",
    },
  };
  /** Added and rejected drafts come with their line only. */
  const HANDLED = {
    added: { id: "a1", status: "added", title: "Added figure", productId: "P9", rejectReason: null, createdAt: "2026-12-20T18:00:00.000Z" },
    rejected: {
      id: "r1",
      status: "rejected",
      title: "Bad figure",
      productId: null,
      rejectReason: "blurry",
      createdAt: "2026-12-20T18:00:00.000Z",
    },
  };

  it("show everything on a draft's card, and the line of a handled one", async () => {
    vi.mocked(api).mockImplementation((async (path: string) => {
      const status = new URLSearchParams(path.split("?")[1]).get("status");
      if (path.startsWith("/admin/imports?"))
        return {
          imports: [status === "draft" ? FULL : HANDLED[status as "added" | "rejected"]],
          counts: { draft: 1, added: 1, rejected: 1 },
        };
      if (path.startsWith("/admin/imports/changes")) return new Promise(() => {});
      if (path === "/admin/photo-backgrounds") return { backgrounds: [] };
      if (path === "/admin/series") return { series: [] };
      return {};
    }) as typeof api);
    const { container } = render(<ImportsScreen ctx={ctx} />);
    const value = async (label: RegExp) => ((await screen.findByLabelText(label)) as HTMLInputElement).value;
    expect(await value(/^Title/)).toBe("Rem Figure");
    expect(await value(/^Description/)).toBe("A prize figure of Rem.");
    expect(await value(/^Alt text/)).toBe("Rem figure in a blue dress");
    expect(await value(/^Maker/)).toBe("Banpresto");
    expect(await value(/^Product line/)).toBe("Relax Time");
    expect(await value(/^Product type/)).toBe("Prize Figure");
    expect(await value(/^New category name/)).toBe("Prize things");
    expect(await value(/^Price \(CAD\)/)).toBe("40.00");
    const text = container.textContent;
    for (const words of [
      "New series: “Re:Zero”",
      "Rem Parade Figure · 2 in stock · hidden",
      "Maker's photo", // where the clean photo came from
      "Edited",
      "Official photo",
      "81A few things to fix",
      "cut-out 90% sure",
      "80% as photographed",
      "Add the size.",
      "Product found online · read as Rem, Relax Time",
      "the product match is weak",
      "Not found, add by hand: size",
      "Facts from: shop.example",
      "$38.00 – $42.00 CAD",
      "typically $40.00 · 3 listings, 1 Canadian",
      "Asking prices only.",
      "US dollars at 1.40",
      "US$30.00 ≈ $42.00 · used Rem prize",
    ])
      expect(text).toContain(words);

    fireEvent.click(screen.getByRole("button", { name: /^Added/ }));
    expect((await screen.findByText("Added figure")).parentElement!.textContent).toMatch(/Added to the shop · .*2026.*View in the store/);
    expect(screen.getByRole("link", { name: /View in the store/ }).getAttribute("href")).toBe("/product/P9");
    fireEvent.click(screen.getByRole("button", { name: /^Rejected/ }));
    expect((await screen.findByText("Bad figure")).parentElement!.textContent).toMatch(/Rejected: blurry · .*2026/);
  });
});

describe("a draft's alt text", () => {
  const ALT = "Boxed figure, from hololive";
  const box = () => screen.queryByLabelText(/^Alt text/) as HTMLInputElement | null;
  const added = () => {
    const call = vi.mocked(api).mock.calls.find(([path]) => path === "/admin/imports/draft-1/add");
    return call && (JSON.parse(String(call[1]?.body)) as { altText?: string | null });
  };

  it("is shown as Gleamshelf sent it, and added as it stands", async () => {
    await openDraft(TAGGED, { altText: ALT });
    expect(box()!.value).toBe(ALT);
    expect(box()!.maxLength).toBe(125);
    pressAdd();
    await waitFor(() => expect(added()?.altText).toBe(ALT));
  });

  it("can be changed", async () => {
    await openDraft(TAGGED, { altText: ALT });
    fireEvent.change(box()!, { target: { value: " Lamy in a blue dress " } });
    pressAdd();
    await waitFor(() => expect(added()?.altText).toBe("Lamy in a blue dress"));
  });

  it("can be cleared, and the box stays", async () => {
    await openDraft(TAGGED, { altText: ALT });
    fireEvent.change(box()!, { target: { value: "" } });
    expect(box()).toBeTruthy();
    pressAdd();
    await waitFor(() => expect(added()?.altText).toBeNull());
  });

  it("asks for a look when the title was corrected and the alt text was not", async () => {
    await openDraft(TAGGED, { altText: ALT });
    const old = /written from the title before you changed it/;
    expect(screen.queryByText(old)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Lamy figure" } });
    expect(screen.getByText(old)).toBeTruthy();
    fireEvent.change(box()!, { target: { value: "Lamy figure, from hololive" } });
    expect(screen.queryByText(old)).toBeNull();
  });

  it("is not shown or sent when the draft came without one", async () => {
    await openDraft(TAGGED);
    expect(box()).toBeNull();
    pressAdd();
    await waitFor(() => expect(added()).toBeTruthy());
    expect(added()).not.toHaveProperty("altText");
  });
});

describe("a draft of something the shop already lists", () => {
  const listed = (id: string, name: string) => ({ id, name, stockCount: 2, imageUrl: null, hidden: false, score: 1 });
  const open = async (over: Record<string, unknown> = {}, answer: Record<string, unknown> = { stockCount: 3 }) => {
    const draft = {
      id: "draft-1",
      status: "draft",
      title: "Rem Luminasta Figure",
      imageUrl: "/taken.jpg",
      beingMade: false,
      matches: [listed("P1", "Rem Luminasta Figure"), listed("P9", "Rem Relax Time Figure")],
      details: { flags: ["Already in the shop"], alreadyListed: { by: "barcode", productIds: ["P1"] } },
      ...over,
    };
    vi.mocked(api).mockImplementation((async (path: string) => {
      if (path.startsWith("/admin/imports?")) return { imports: [draft], counts: { draft: 1, added: 0, rejected: 0 } };
      if (path.startsWith("/admin/imports/changes")) return new Promise(() => {});
      if (path === "/admin/photo-backgrounds") return { backgrounds: [] };
      if (path === "/admin/series") return { series: [] };
      return answer;
    }) as typeof api);
    render(<ImportsScreen ctx={ctx} />);
    await screen.findByText(/^(Already|This was already) in the shop$/);
  };
  const sentTo = (path: string) =>
    vi
      .mocked(api)
      .mock.calls.filter(([p]) => p === path)
      .map(([, o]) => JSON.parse(String(o?.body)) as unknown);
  const fullDraft = () => screen.getByRole("button", { name: "Make the full draft anyway" }) as HTMLButtonElement;
  const adds = () => screen.queryAllByRole("button", { name: /to its stock$/ }) as HTMLButtonElement[];

  it("shows that listing, its stock and how it was matched, and adds one to it in one click", async () => {
    await open();
    expect(document.body.textContent).toContain("Rem Luminasta Figure · 2 in stock");
    expect(screen.getByText(/Matched by the barcode in your photo/)).toBeTruthy();
    // only the listing it is: not the look-alike, and nothing to make a second listing with
    expect(document.body.textContent).not.toContain("Relax Time");
    expect(screen.queryByRole("button", { name: "Add to the shop" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add 1 to its stock" }));
    await waitFor(() => expect(sentTo("/admin/imports/draft-1/restock")).toEqual([{ productId: "P1", quantity: 1 }]));
    await waitFor(() => expect(ctx.flash).toHaveBeenCalledWith("Added 1 to Rem Luminasta Figure (now 3 in stock)"));
  });

  it("adds as many as are typed, and never a number that is not one", async () => {
    await open();
    const box = screen.getByLabelText("How many you have");
    for (const wrong of ["", "0", "1.5", "x"]) {
      fireEvent.change(box, { target: { value: wrong } });
      expect(adds()[0].disabled).toBe(true);
    }
    fireEvent.change(box, { target: { value: "4" } });
    fireEvent.click(adds()[0]);
    await waitFor(() => expect(sentTo("/admin/imports/draft-1/restock")).toEqual([{ productId: "P1", quantity: 4 }]));
  });

  it("asks for the full draft anyway, and waits while it is made", async () => {
    await open();
    fireEvent.click(fullDraft());
    await waitFor(() => expect(sentTo("/admin/listing-jobs/drafts/draft-1")).toEqual([{ fullDraft: true }]));
    cleanup();
    await open({ beingMade: true });
    expect(screen.getByRole("status").textContent).toMatch(/is making the full draft/);
    expect(fullDraft().disabled).toBe(true);
    expect(adds()[0].disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Cancel the full draft" })).toBeNull();
  });

  it("can cancel the full draft while it waits for the photo computer", async () => {
    await open({ beingMade: true, waitingJobId: "job-1" });
    expect(screen.getByRole("status").textContent).toMatch(/Waiting for the photo computer/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel the full draft" }));
    await waitFor(() => expect(sentTo("/admin/listing-jobs/job-1/cancel")).toEqual([{}]));
    await waitFor(() => expect(ctx.flash).toHaveBeenCalledWith(expect.stringMatching(/^Cancelled/)));
  });

  it("offers each listing that shares the barcode, and says what the box matched by", async () => {
    await open({ details: { alreadyListed: { by: "identity", productIds: ["P1", "P9"] } } });
    expect(adds()).toHaveLength(2);
    expect(screen.getByText(/Matched by what the box says/)).toBeTruthy();
  });

  it("whose listing is gone can still have its full draft, or be rejected", async () => {
    await open({ matches: [], details: { alreadyListed: { by: "barcode", productIds: [] } } });
    expect(adds()).toHaveLength(0);
    expect(fullDraft().disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm reject" }));
    await waitFor(() => expect(sentTo("/admin/imports/draft-1/reject")).toEqual([{ reason: null }]));
  });
});

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { DEFAULT_SETTINGS } from "./data";
import { ImportsScreen } from "./Imports";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const ctx = { data: { categories: [], settings: DEFAULT_SETTINGS }, flash: vi.fn(), reload: vi.fn(), go: vi.fn() } as unknown as Ctx;

/** Opens Imports with one draft whose lookup says `detail`, and gives its price box. */
async function openDraft(detail: string, more: { altText?: string | null } = {}) {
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

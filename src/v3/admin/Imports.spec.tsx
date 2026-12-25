import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { DEFAULT_SETTINGS } from "./data";
import { ImportsScreen } from "./Imports";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const ctx = { data: { categories: [], settings: DEFAULT_SETTINGS }, flash: vi.fn(), reload: vi.fn(), go: vi.fn() } as unknown as Ctx;

/** Opens Imports with one draft whose lookup says `detail`, and gives its price box. */
async function openDraft(detail: string) {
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
    details: { lookup: { state: "off", read: null, detail } },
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

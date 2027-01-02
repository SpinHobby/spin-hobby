import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { HeroSlide } from "../types";
import { DEFAULT_SETTINGS, type AdminData } from "./data";
import { HomepageScreen, type Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
vi.mock("./FeaturedCard", () => ({ FeaturedCard: () => null }));
vi.mock("./BoothPhotos", () => ({ BoothPhotosCard: () => null }));
vi.mock("../glossary/GlossaryCard", () => ({ GlossaryCard: () => null }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const product = (id: string, name: string) => ({
  id,
  variationId: `${id}-v`,
  name,
  priceCents: 1000,
  status: "in",
  images: [`https://example.test/${id}.jpg`],
});
const AD: HeroSlide = {
  id: "ad-1",
  headline: "Sale",
  subheading: null,
  image_url: null,
  link_url: null,
  is_visible: true,
  sort_order: 0,
  backdrop: "chosen",
  product_ids: [],
};
let byId: () => Promise<{ items: unknown[] }>;
const calls = (start: string) =>
  vi
    .mocked(api)
    .mock.calls.map(([path]) => String(path))
    .filter((path) => path.startsWith(start));

beforeEach(() => {
  vi.mocked(api).mockImplementation((async (path: string) => {
    if (path.startsWith("/products?ids=")) return byId();
    if (path.startsWith("/products?q=")) return { items: [product("old", "Older figure")] };
    return { focus: {} };
  }) as typeof api);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** The screen with one ad showing these products, none of them among the few the admin starts with. */
function show(...picked: string[]) {
  function Screen() {
    const [data, setData] = useState({
      slides: [{ ...AD, product_ids: picked }],
      products: [],
      events: [],
      previewSlides: [],
      promos: { closingSoon: 0, maxDiscountPct: 0 },
      settings: DEFAULT_SETTINGS,
      settingsLoaded: true,
    } as unknown as AdminData);
    return <HomepageScreen ctx={{ data, setData, flash: vi.fn(), reload: vi.fn(), isOwner: true } as unknown as Ctx} />;
  }
  return render(
    <MemoryRouter>
      <Screen />
    </MemoryRouter>,
  );
}
/** The list of products picked for the ad. */
const picks = () => within(document.querySelector<HTMLElement>(".ad-ads__picked")!);

describe("the products picked for a banner ad", () => {
  it("can be any in the shop, and a new pick shows its name at once", async () => {
    show();
    fireEvent.change(screen.getByLabelText("Find a product to show behind the ad"), { target: { value: "older" } });
    fireEvent.click(await screen.findByRole("button", { name: "Older figure" }));
    expect(picks().getByText("Older figure")).toBeTruthy();
    expect(calls("/products?q=")[0]).toBe("/products?q=older&limit=8");
    expect(calls("/products?ids=")).toEqual([]);
    const put = vi.mocked(api).mock.calls.find(([, init]) => init?.method === "PUT")!;
    expect(put[0]).toBe("/admin/homepage/slides/ad-1");
    expect(JSON.parse(String(put[1]?.body))).toEqual({ productIds: ["old"] });
  });

  it("show their name, photo and Face button, and only one the shop no longer has reads so", async () => {
    byId = async () => ({ items: [product("old", "Older figure")] });
    show("old", "sold-off");
    expect(picks().getAllByText("Loading…")).toHaveLength(2);
    await waitFor(() => expect(picks().getByText("Older figure")).toBeTruthy());
    expect(calls("/products?ids=")).toEqual(["/products?ids=old%2Csold-off&limit=60"]);
    expect(picks().getAllByRole("button", { name: /Face/ })).toHaveLength(1);
    expect(picks().getAllByText("No longer in the shop")).toHaveLength(1);
  });

  it("are never called gone because the request failed", async () => {
    byId = async () => Promise.reject(new Error("down"));
    show("old");
    await waitFor(() => expect(picks().getByText("Could not load")).toBeTruthy());
    expect(picks().queryByText("No longer in the shop")).toBeNull();
  });
});

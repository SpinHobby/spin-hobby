import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { PhotoSide, Product } from "../types";
import { DEFAULT_SETTINGS } from "./data";
import { AddProductDrawer } from "./Merch";
import type { Ctx } from "./Screens";
import { SquarePhotos } from "./SquarePhotos";

vi.mock("../../lib/api", () => ({ api: vi.fn(), apiBlob: vi.fn(), apiFile: vi.fn() }));

// the page may be slow to answer on a busy computer
configure({ asyncUtilTimeout: 20_000 });

// A picture here is a file that says its own size ("4000x3000"), and so does the address it is uploaded to.
const picture = (width: number, height: number) => new File([`${width}x${height}`], "photo.jpg", { type: "image/jpeg" });
const sizeIn = async (blob: Blob) => (await blob.text()).split("x").map(Number);
const SHOP = "https://shop.test/";

let sent: { path: string; body: unknown }[] = [];
const bodyOf = <T,>(path: string) => sent.find((s) => s.path === path)?.body as T;
/** The sizes uploaded to `path`, in order. */
const uploaded = (path: string) =>
  sent.filter((s) => s.path === path && s.body).map((s) => atob((s.body as { data: string }).data.split(",")[1]!));

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => {
  sent = [];
  // not a Response: on some versions of Node its blob is Node's own, which jsdom's File does not take as a file
  vi.stubGlobal("fetch", async (url: string) => ({ blob: async () => new Blob([url.replace(SHOP, "")], { type: "image/webp" }) }));
  vi.stubGlobal("createImageBitmap", async (blob: Blob) => {
    const [width, height] = await sizeIn(blob);
    return { width, height, close: () => {} };
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: () => {}, fillRect: () => {} } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done, type) {
    done(new Blob([`${this.width}x${this.height}`], { type }));
  });
  vi.mocked(api).mockImplementation((async (path: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    sent.push({ path, body });
    if (path === "/admin/uploads") return { url: SHOP + uploaded(path).at(-1) };
    if (path === "/admin/series") return { series: [] };
    if (path === "/admin/photo-backgrounds") return { backgrounds: [] };
    if (path === "/cashier/identify") return { title: "Rem Figure", description: "A figure.", category: "Figures" };
    if (path === "/admin/products/SQ1/photos") return { shown: [], hidden: [] };
    if (path.startsWith("/admin/products/SQ1/")) return new Promise(() => {});
    return {};
  }) as typeof api);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(api).mockReset();
  vi.unstubAllGlobals();
});

const ctxWith = (photo_max_side?: PhotoSide | null) =>
  ({
    data: { settings: { ...DEFAULT_SETTINGS, photo_max_side }, categories: [], readiness: { appAndLocationConnected: true } },
    flash: vi.fn(),
    reload: vi.fn(),
  }) as unknown as Ctx;
const pickPhoto = (container: HTMLElement) =>
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [picture(4000, 3000)] } });

/** Opens Add product and adds one 4000 x 3000 photo; `done` once it is uploaded. */
async function addProductWithPhoto(photo_max_side?: PhotoSide | null) {
  const { container } = render(<AddProductDrawer ctx={ctxWith(photo_max_side)} onClose={() => {}} />);
  pickPhoto(container);
  await screen.findByLabelText("Remove photo");
}

describe("Add product", () => {
  it.each([
    ["at 1200 px with a server that has no photo size", undefined, "1200x900"],
    ["at 1200 px until the owner chooses a photo size", null, "1200x900"],
    ["at the size chosen", 3072 as const, "3072x2304"],
  ])("uploads a photo %s", async (_name, side, size) => {
    await addProductWithPhoto(side);
    expect(uploaded("/admin/uploads")).toEqual([size]);
  });

  it("saves a product of our database only with smaller copies of photos that were added for Square", async () => {
    await addProductWithPhoto(3072);
    fireEvent.click(screen.getByRole("button", { name: /More details/ }));
    fireEvent.click(screen.getByLabelText(/Keep it only in our database/));
    fireEvent.change(screen.getByPlaceholderText("e.g. Rem 1/7 Scale Figure"), { target: { value: "Rem" } });
    fireEvent.change(screen.getByLabelText(/^Price/), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to shop" }));
    await waitFor(() => expect(bodyOf("/admin/products")).toBeTruthy());
    expect(bodyOf<{ imageUrls: string[] }>("/admin/products").imageUrls).toEqual([`${SHOP}1200x900`]);
  });

  it("shows the AI that writes the title a copy of 1200 px", async () => {
    await addProductWithPhoto(3072);
    fireEvent.click(screen.getByLabelText(/Remove the green backdrop/));
    fireEvent.click(screen.getByLabelText(/Write the title/));
    fireEvent.click(screen.getByRole("button", { name: /^Apply/ }));
    await waitFor(() => expect(bodyOf("/cashier/identify")).toBeTruthy());
    expect(await sizeIn(bodyOf<FormData>("/cashier/identify").get("photo") as File)).toEqual([1200, 900]);
  });
});

describe("a photo added to a Square product", () => {
  it.each([
    ["1600 px, and asks for no size, until the owner chooses one", null, "1600x1200", undefined],
    ["the size chosen", 3072 as const, "3072x2304", 3072],
  ])("is sent at %s", async (_name, side, size, maxSide) => {
    const p = { id: "SQ1", name: "Rem", images: [] } as unknown as Product;
    const { container } = render(<SquarePhotos ctx={ctxWith(side)} p={p} onChanged={() => {}} />);
    await screen.findByText(/No photos shown/);
    pickPhoto(container);
    await waitFor(() => expect(uploaded("/admin/products/SQ1/photos")).toEqual([size]));
    expect(sent.find((s) => s.path === "/admin/products/SQ1/photos" && s.body)!.body).toEqual({
      data: expect.any(String),
      contentType: "image/webp",
      ...(maxSide && { maxSide }),
    });
  });
});

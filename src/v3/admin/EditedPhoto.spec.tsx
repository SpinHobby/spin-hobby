import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { Product } from "../types";
import { DEFAULT_SETTINGS } from "./data";
import { ProductDrawer, type Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn(), apiBlob: vi.fn(), apiFile: vi.fn() }));
// the editor itself is not tried here: it gives back a finished picture at once
vi.mock("./photoEditorChunk", () => ({
  preloadPhotoEditor: () => {},
  loadPhotoEditor: async () => ({
    default: ({ onDone }: { onDone: (r: object) => void }) => (
      <button type="button" onClick={() => onDone({ blob: new Blob(["x"], { type: "image/webp" }), width: 800, height: 800 })}>
        Finish editing
      </button>
    ),
  }),
}));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const OLD = "https://shop.test/old.jpg";
const OTHER = "https://shop.test/other.jpg";
let uploads = 0;
let saved: { imageUrls: string[]; photoReplaces: Record<string, string> } | null = null;

beforeEach(() => {
  uploads = 0;
  saved = null;
  vi.mocked(api).mockImplementation((async (path: string, init?: RequestInit) => {
    if (path === "/admin/uploads") return { url: `https://shop.test/edited-${++uploads}.webp` };
    if (path === "/admin/products/manual-1/catalog") saved = JSON.parse(String(init!.body));
    if (path.endsWith("/photo-alts")) return { alts: {} };
    if (path === "/admin/series") return { series: [] };
    return new Promise(() => {});
  }) as typeof api);
});
afterEach(cleanup);

const open = () => {
  const p = {
    id: "manual-1",
    name: "Keychain",
    source: "manual",
    priceCents: 900,
    stockCount: 1,
    images: [OLD, OTHER],
  } as unknown as Product;
  const ctx = {
    data: { settings: DEFAULT_SETTINGS, categories: [], products: [p] },
    flash: vi.fn(),
    reload: vi.fn(),
    setData: vi.fn(),
  } as unknown as Ctx;
  const nothing = () => {};
  render(
    <ProductDrawer
      ctx={ctx}
      p={p}
      onClose={nothing}
      onSaved={nothing}
      onMove={nothing}
      onToggleVisible={nothing}
      visibilityBusy={false}
      onZeroHide={nothing}
    />,
  );
};
const editFirst = async (result: string) => {
  fireEvent.click(screen.getAllByRole("button", { name: "Edit photo" })[0]!);
  fireEvent.click(await screen.findByRole("button", { name: "Finish editing" }));
  await waitFor(() => expect(document.querySelector(`.ad-photos__item img[src="${result}"]`)).toBeTruthy());
};
const save = async () => {
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  await waitFor(() => expect(saved).toBeTruthy());
  return saved!;
};

it("saves an edited photo with the one it replaces, so it keeps that one's alt text, also when it was edited twice", async () => {
  open();
  await editFirst("https://shop.test/edited-1.webp");
  await editFirst("https://shop.test/edited-2.webp");
  const { imageUrls, photoReplaces } = await save();
  expect(imageUrls).toEqual(["https://shop.test/edited-2.webp", OTHER]);
  expect(photoReplaces).toEqual({ "https://shop.test/edited-2.webp": OLD });
});

it("says nothing is replaced when no photo was edited", async () => {
  open();
  expect(await save()).toMatchObject({ imageUrls: [OLD, OTHER], photoReplaces: {} });
});

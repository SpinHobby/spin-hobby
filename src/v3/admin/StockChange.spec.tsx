import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { Product } from "../types";
import { DEFAULT_SETTINGS } from "./data";
import { InlineStock } from "./Merch";
import { ProductDrawer, type Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn(), apiBlob: vi.fn(), apiFile: vi.fn() }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

/** The shop's own count, which a sale can change while the page is open. */
let inShop: number | null = 1;
let sent: Record<string, unknown>[] = [];
const MESSAGE = "The stock changed while you were editing, so nothing was saved.";

beforeEach(() => {
  inShop = 1;
  sent = [];
  vi.mocked(api).mockImplementation((async (path: string, init?: RequestInit) => {
    if (path === "/admin/products/manual-1/catalog") {
      const body = JSON.parse(String(init!.body));
      sent.push(body);
      if ("expectedStock" in body && body.expectedStock !== inShop)
        throw Object.assign(new Error(MESSAGE), { status: 409, payload: { code: "STOCK_CHANGED", stockCount: inShop } });
      if ("stockCount" in body) inShop = body.stockCount;
      return { success: true };
    }
    if (path.endsWith("/photo-alts")) return { alts: {} };
    if (path === "/admin/series") return { series: [] };
    return new Promise(() => {});
  }) as typeof api);
});
afterEach(cleanup);

const product = (stockCount: number) =>
  ({ id: "manual-1", name: "Keychain", source: "manual", priceCents: 900, stockCount, images: [] }) as unknown as Product;
const context = (p: Product) =>
  ({
    data: { settings: DEFAULT_SETTINGS, categories: [], products: [p] },
    flash: vi.fn(),
    reload: vi.fn(),
    setData: vi.fn(),
  }) as unknown as Ctx;

const openDrawer = (more: Partial<Product> = {}) => {
  const p = { ...product(1), ...more };
  const ctx = context(p);
  const onSaved = vi.fn();
  const nothing = () => {};
  render(
    <ProductDrawer
      ctx={ctx}
      p={p}
      onClose={nothing}
      onSaved={onSaved}
      onMove={nothing}
      onToggleVisible={nothing}
      visibilityBusy={false}
      onZeroHide={nothing}
    />,
  );
  return { ctx, onSaved };
};
const rename = () => fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Key ring" } });
const stockInput = () => screen.getByLabelText<HTMLInputElement>("Units in stock");
const save = async (times: number) => {
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Save/ }).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  await waitFor(() => expect(sent).toHaveLength(times));
};

it("leaves the stock alone when only something else was changed, so a sale made meanwhile stands", async () => {
  const { onSaved } = openDrawer();
  rename();
  inShop = 0; // sold while the drawer was open
  await save(1);
  expect(sent[0]).toMatchObject({ name: "Key ring" });
  expect(sent[0]).not.toHaveProperty("stockCount");
  expect(inShop).toBe(0);
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(onSaved.mock.calls[0]![0]).not.toHaveProperty("stockCount");
});

it("sends a changed stock with the count it was made from, and shows the count now when that has moved", async () => {
  const { ctx } = openDrawer();
  rename();
  fireEvent.change(stockInput(), { target: { value: "4" } });
  inShop = 0;
  await save(1);
  expect(sent[0]).toMatchObject({ stockCount: 4, expectedStock: 1 });
  await waitFor(() => expect(ctx.flash).toHaveBeenCalledWith(MESSAGE));
  expect(stockInput().value).toBe("0");
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Key ring");

  fireEvent.change(stockInput(), { target: { value: "3" } });
  await save(2);
  expect(sent[1]).toMatchObject({ name: "Key ring", stockCount: 3, expectedStock: 0 });
  expect(inShop).toBe(3);
});

const Row = ({ ctx, from }: { ctx: Ctx; from: number }) => {
  const [stock, setStock] = useState<number | null>(from);
  return <InlineStock ctx={ctx} p={{ ...product(from), stockCount: stock }} onChange={setStock} />;
};

it("adds and takes one from the count as it is now, not from the one the list was loaded with", async () => {
  const ctx = context(product(3));
  render(<Row ctx={ctx} from={3} />);
  inShop = 1; // two sold since
  fireEvent.click(screen.getByRole("button", { name: "One more Keychain" }));
  await waitFor(() => expect(inShop).toBe(2));
  await waitFor(() => expect(screen.getByText("2")).toBeTruthy());
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "One less Keychain" }).disabled).toBe(false));
  inShop = 0;
  fireEvent.click(screen.getByRole("button", { name: "One less Keychain" }));
  await waitFor(() => expect(screen.getByText("0")).toBeTruthy());
  expect(inShop).toBe(0);
  expect(ctx.flash).not.toHaveBeenCalled();
});

it("puts the count back when the change could not be saved", async () => {
  vi.mocked(api).mockRejectedValue(new Error("No connection"));
  const ctx = context(product(3));
  render(<Row ctx={ctx} from={3} />);
  fireEvent.click(screen.getByRole("button", { name: "One more Keychain" }));
  await waitFor(() => expect(ctx.flash).toHaveBeenCalledWith("No connection"));
  expect(screen.getByText("3")).toBeTruthy();
});

it("says how many units are kept for paid pre-orders, so staff enter every unit they have", () => {
  openDrawer({ reservedPreorders: 5 });
  expect(screen.getByText(/5 paid pre-order units are still to be sent\. Enter every unit you have: the shop keeps 5 back\./)).toBeTruthy();
  cleanup();
  openDrawer({ reservedPreorders: 0 });
  expect(screen.queryByText(/still to be sent/)).toBeNull();
});

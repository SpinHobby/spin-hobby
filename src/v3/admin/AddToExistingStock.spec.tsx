import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { DEFAULT_SETTINGS } from "./data";
import { AddProductDrawer } from "./Merch";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn(), apiBlob: vi.fn(), apiFile: vi.fn() }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });
afterEach(cleanup);

it("sends the same addition again after an error, and a new one after it worked", async () => {
  const sent: { quantity: number; requestKey: string }[] = [];
  vi.mocked(api).mockImplementation((async (path: string, init?: RequestInit) => {
    if (path.startsWith("/admin/products/by-barcode/"))
      return { product: { id: "SQ1", name: "Rem Figure", source: "square", stockCount: 0, isActive: true } };
    if (path === "/admin/products/SQ1/add-stock") {
      sent.push(JSON.parse(String(init!.body)));
      if (sent.length === 1) throw new Error("Square said: timeout");
      return { stockCount: 1 };
    }
    if (path === "/admin/series") return { series: [] };
    return new Promise(() => {});
  }) as typeof api);
  const ctx = {
    data: { settings: DEFAULT_SETTINGS, categories: [], products: [], readiness: { appAndLocationConnected: true } },
    flash: vi.fn(),
    reload: vi.fn(),
    setData: vi.fn(),
  } as unknown as Ctx;
  render(<AddProductDrawer ctx={ctx} onClose={() => {}} />);
  const typeCode = () => fireEvent.change(screen.getByPlaceholderText("scan or type"), { target: { value: "4901234567894" } });
  const press = async (times: number) => {
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Add 1 to its stock instead" });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(sent).toHaveLength(times));
  };

  typeCode();
  await press(1);
  await waitFor(() => expect(ctx.flash).toHaveBeenCalledWith("Square said: timeout"));
  await press(2);
  expect(sent[0]!.requestKey).toBeTruthy();
  expect(sent[1]).toEqual(sent[0]);

  await waitFor(() => expect(ctx.flash).toHaveBeenCalledWith("Rem Figure: stock is now 1"));
  typeCode();
  await press(3);
  expect(sent[2]!.requestKey).not.toBe(sent[0]!.requestKey);
});

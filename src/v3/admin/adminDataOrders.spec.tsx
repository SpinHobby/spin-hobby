import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { useAdminData } from "./data";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
afterEach(cleanup);

/** The admin's data with `total` orders waiting to ship (numbered 1, the oldest, up), and the order lists it asked for. */
const load = async (total: number | "down") => {
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation((async (path: string) => {
    if (!path.startsWith("/admin/orders")) return { items: [] };
    if (total === "down") throw new Error("The shop did not answer");
    const query = new URLSearchParams(path.split("?")[1]);
    const newestFirst = Array.from({ length: total }, (_, i) => ({ id: total - i }));
    const offset = Number(query.get("offset") ?? 0);
    return { items: newestFirst.slice(offset, offset + Number(query.get("limit"))), total };
  }) as typeof api);
  const { result } = renderHook(() => useAdminData(true));
  await waitFor(() => expect(result.current.data.loading).toBe(false));
  const asked = vi
    .mocked(api)
    .mock.calls.map(([path]) => path)
    .filter((path) => path.startsWith("/admin/orders"));
  return { data: result.current.data, asked };
};

describe("the admin's orders waiting to ship", () => {
  it("asks for the orders to ship only", async () => {
    const { data, asked } = await load(3);
    expect(asked).toEqual(["/admin/orders?view=to-ship&limit=100"]);
    expect(data.orders.map((o) => o.id)).toEqual([3, 2, 1]);
    expect(data.toShipTotal).toBe(3);
  });

  it("gets the oldest ones too when there are more than a page", async () => {
    const { data, asked } = await load(130);
    expect(asked).toHaveLength(2);
    expect(data.orders.map((o) => o.id)).toEqual(expect.arrayContaining([1, 2, 3, 4, 5, 6]));
    expect(data.toShipTotal).toBe(130);
  });

  it("tells a request that failed from no orders", async () => {
    expect((await load(0)).data.toShipTotal).toBe(0);
    const { data } = await load("down");
    expect(data.toShipTotal).toBeNull();
    expect(data.errors).toEqual(["The shop did not answer"]);
  });
});

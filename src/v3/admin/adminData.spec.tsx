import { act, configure, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { DEFAULT_SETTINGS, useAdminData } from "./data";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const real = { ...DEFAULT_SETTINGS, payment_provider: "square" as const, shipping_standard_cents: 1299, ship_from_postal: "T2P 1J9" };
/** Every request the admin starts with answers; the settings one only while `settings()` says so. */
const answer = (settings: () => boolean) =>
  vi.mocked(api).mockImplementation((async (path: string) => {
    if (path !== "/admin/settings") return { items: [], slides: [], events: [], categories: [] };
    if (!settings()) throw new Error("The settings timed out");
    return { settings: real, liveFx: { cadUsd: 0.71, date: "2026-12-01" } };
  }) as typeof api);

afterEach(() => vi.clearAllMocks());

describe("the admin's settings", () => {
  it("are not taken as loaded when the request fails, and load on a retry", async () => {
    let up = false;
    answer(() => up);
    const { result } = renderHook(() => useAdminData(true));
    await waitFor(() => expect(result.current.data.loading).toBe(false));
    expect(result.current.data.settingsLoaded).toBe(false);
    expect(result.current.data.errors).toEqual(["The settings timed out"]);

    up = true;
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data.settingsLoaded).toBe(true));
    expect(result.current.data.settings).toEqual(real);
  });

  it("stay as they were when a later reload fails", async () => {
    let up = true;
    answer(() => up);
    const { result } = renderHook(() => useAdminData(true));
    await waitFor(() => expect(result.current.data.settingsLoaded).toBe(true));

    up = false;
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data.errors).toEqual(["The settings timed out"]));
    expect(result.current.data).toMatchObject({ settings: real, settingsLoaded: true, liveFx: { cadUsd: 0.71 } });
  });
});

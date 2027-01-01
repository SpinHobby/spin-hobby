import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { StoreSettings } from "../types";
import { DEFAULT_SETTINGS, type AdminData } from "./data";
import { SettingsScreen, type Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
vi.mock("./EbaySettings", () => ({ EbaySettings: () => null }));
vi.mock("./PackedSizeCounts", () => ({ PackedSizeCounts: () => null }));

const SHOP: StoreSettings = {
  ...DEFAULT_SETTINGS,
  shipping_standard_cents: 1299,
  ship_from_postal: "T2P 1J9",
  maintenance_message: "Back soon",
  photo_max_side: 2048,
};
const flash = vi.fn();
const reload = vi.fn();

/** The screen with the admin's real way of keeping its data; the server answers a save with everything it holds. */
function show(data: Partial<AdminData> = {}) {
  let stored = SHOP;
  vi.mocked(api).mockImplementation((async (_path: string, init?: RequestInit) => {
    stored = { ...stored, ...JSON.parse(String(init?.body)) };
    return { settings: stored };
  }) as typeof api);
  function Screen() {
    const [state, setData] = useState({ settings: SHOP, settingsLoaded: true, loading: false, ...data } as AdminData);
    return <SettingsScreen ctx={{ data: state, setData, reload, flash, isOwner: true } as unknown as Ctx} />;
  }
  render(<Screen />);
}
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
/** What was sent, in order. */
const sent = () => vi.mocked(api).mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("Settings", () => {
  it("shows no form, buttons or Save until the shop's own settings have loaded", () => {
    show({ settingsLoaded: false, settings: DEFAULT_SETTINGS });
    expect(screen.getByRole("alert").textContent).toContain("The settings could not load.");
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect(screen.queryByRole("button", { name: /maintenance|PayPal/ })).toBeNull();
    fireEvent.click(button("Try again"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("says it is loading meanwhile", () => {
    show({ settingsLoaded: false, loading: true });
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("sends only the fields that were changed", async () => {
    show();
    type("Maximum days", "5");
    fireEvent.click(button("Save settings"));
    await waitFor(() => expect(flash).toHaveBeenCalledWith("Settings saved"));
    expect(sent()).toEqual([{ handling_days_max: 5 }]);
  });
});

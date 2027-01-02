import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { StoreSettings } from "../types";
import { DEFAULT_SETTINGS, type AdminData } from "./data";
import { SettingsScreen, type Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
vi.mock("./EbaySettings", () => ({ EbaySettings: () => null }));
vi.mock("./PackedSizeCounts", () => ({ PackedSizeCounts: () => null }));
vi.mock("./PolicyReports", () => ({ PolicyReports: () => null }));
vi.mock("./SetupChecklist", () => ({ SetupChecklist: () => <div>Server checklist</div> }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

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
function show(data: Partial<AdminData> = {}, isOwner = true) {
  let stored = SHOP;
  vi.mocked(api).mockImplementation((async (_path: string, init?: RequestInit) => {
    stored = { ...stored, ...JSON.parse(String(init?.body)) };
    stored.ship_from_postal = stored.ship_from_postal?.toUpperCase();
    return { settings: stored };
  }) as typeof api);
  function Screen() {
    const [state, setData] = useState({ settings: SHOP, settingsLoaded: true, loading: false, ...data } as AdminData);
    return <SettingsScreen ctx={{ data: state, setData, reload, flash, isOwner } as unknown as Ctx} />;
  }
  render(<Screen />);
}
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const field = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label);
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

  it("shows the server checklist to the owner, loaded settings or not, and not to staff", () => {
    show({ settingsLoaded: false });
    expect(screen.getByText("Server checklist")).toBeTruthy();
    cleanup();
    show({}, false);
    expect(screen.getByText(/read-only for staff/)).toBeTruthy();
    expect(screen.queryByText("Server checklist")).toBeNull();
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

  it("keeps what is typed when another setting is saved at once", async () => {
    show();
    type(/^Standard .*days/, "9.50");
    fireEvent.click(button(/^Square Payments/));
    await waitFor(() => expect(flash).toHaveBeenCalledWith("Checkout now uses Square Payments"));
    fireEvent.click(screen.getByRole("radio", { name: /Maximum/ }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()).toEqual([{ payment_provider: "square" }, { photo_max_side: 4096 }]);
    expect(field(/^Standard .*days/).value).toBe("9.50");
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    fireEvent.click(button("Reset"));
    expect(field(/^Standard .*days/).value).toBe("12.99");
  });

  it("turns maintenance mode on with the message on screen, once it is confirmed", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    show();
    type(/^Message shown/, " Back at 6 pm ");
    fireEvent.click(button("Turn maintenance mode on"));
    expect(confirm.mock.calls[0][0]).toContain("offline for shoppers");
    expect(sent()).toEqual([]);

    confirm.mockReturnValue(true);
    fireEvent.click(button("Turn maintenance mode on"));
    fireEvent.click(await screen.findByRole("button", { name: "Turn maintenance mode off" }));
    expect(field(/^Message shown/).value).toBe("Back at 6 pm");
    await waitFor(() => expect(button("Turn maintenance mode on").disabled).toBe(false));
    expect(confirm).toHaveBeenCalledTimes(2); // turning it off asks nothing
    expect(sent()).toEqual([{ maintenance_mode: true, maintenance_message: "Back at 6 pm" }, { maintenance_mode: false }]);
  });

  it("shows a saved field as the server keeps it, unless it was edited again meanwhile", async () => {
    show();
    type(/^Ship from: postal code/, "t3a 0a1");
    type("City", "Calgary");
    fireEvent.click(button("Save settings"));
    type("City", "Edmonton");
    await waitFor(() => expect(field(/^Ship from: postal code/).value).toBe("T3A 0A1"));
    expect(sent()).toEqual([{ ship_from_postal: "t3a 0a1", ship_from_city: "Calgary" }]);
    expect(field("City").value).toBe("Edmonton");
    fireEvent.click(button("Reset"));
    expect(field("City").value).toBe("Calgary");
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });

  it.each([
    [/^Standard .*days/, "  ", "Standard shipping is empty. Type 0 if it should be free."],
    [/^Free standard shipping over/, "", "Free standard shipping over is empty. Type 0 for no free shipping."],
    ["Minimum days", "", "Handling time: minimum days is empty."],
    [/^Backup rate/, "", "Backup rate is empty."],
    ["Width in cm", "", "Default item: width is empty."],
    [/^Standard .*days/, "8.999", "Standard shipping must be an amount such as 8.99"],
    [/^Express .*days/, "8.9.9", "Express shipping must be an amount such as 8.99"],
    [/^Low-stock/, "1.5", "Low-stock threshold must be a whole number, 0 or more"],
    ["Width in cm", "0", "Default item: width must be a whole number above 0"],
    [/^Backup rate/, "0", "Backup rate must be a number above 0, such as 0.73"],
  ])("does not save %s as %j, and says why", (label, value, why) => {
    show();
    type(label, value);
    fireEvent.click(button("Save settings"));
    expect(flash).toHaveBeenCalledWith(why);
    expect(sent()).toEqual([]);
  });

  it("saves a typed 0, and says that no amount means no free shipping", async () => {
    show();
    expect(document.body.textContent).toContain("Free shipping on orders over $75 CAD");
    type(/^Standard .*days/, "0");
    type(/^Free standard shipping over/, "0");
    type("Packaging per order (g)", "0");
    expect(document.body.textContent).toContain("no free shipping)");
    fireEvent.click(button("Save settings"));
    await waitFor(() => expect(flash).toHaveBeenCalledWith("Settings saved"));
    expect(sent()).toEqual([{ shipping_standard_cents: 0, free_shipping_threshold_cents: 0, packaging_weight_g: 0 }]);
  });
});

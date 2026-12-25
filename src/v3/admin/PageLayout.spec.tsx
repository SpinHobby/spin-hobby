import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { api } from "../../lib/api";
import { DEFAULT_LAYOUT, type StorefrontLayout } from "../storefront/layout";
import { PageLayoutCard } from "./PageLayout";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const announcement = { text: "Closed Dec 24-28", link: null, startsAt: null, endsAt: null, countdown: false };
const show = (layout: Partial<StorefrontLayout> = {}) => {
  const settings = { storefront_layout: { ...DEFAULT_LAYOUT, announcement, ...layout } };
  render(
    <MemoryRouter>
      <PageLayoutCard ctx={{ data: { settings }, isOwner: true, flash: vi.fn(), setData: vi.fn() } as unknown as Ctx} />
    </MemoryRouter>,
  );
};
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => screen.getByRole("button", { name: "Save layout" }) as HTMLButtonElement;
const sent = () => JSON.parse(String(vi.mocked(api).mock.calls[0][1]?.body)).storefront_layout as StorefrontLayout;

beforeEach(() => {
  vi.mocked(api).mockResolvedValue({ settings: {} });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("the sponsor badge in Page layout", () => {
  it("saves only once the event's permission is ticked, with its days on the shop's clock, and leaves the announcement alone", async () => {
    show();
    type(/^Sponsor badge/, "Sponsor of Example Con");
    type(/^Badge link/, "/events");
    type(/^Badge starts/, "2027-05-01T00:00");
    type(/^Badge ends/, "2027-05-24T00:00");
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/^The event has allowed us/));
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(sent()).toMatchObject({
      announcement,
      sponsor: {
        text: "Sponsor of Example Con",
        link: "/events",
        startsAt: "2027-05-01T06:00:00.000Z",
        endsAt: "2027-05-24T06:00:00.000Z",
        allowed: true,
      },
    });
  });

  it("asks for the tick again when the words change", () => {
    show({ sponsor: { text: "Sponsor of Example Con", link: null, startsAt: null, endsAt: null, allowed: true } });
    type(/^Badge link/, "/events");
    expect(save().disabled).toBe(false);
    type(/^Sponsor badge/, "Sponsor of Another Con");
    expect((screen.getByLabelText(/^The event has allowed us/) as HTMLInputElement).checked).toBe(false);
    expect(save().disabled).toBe(true);
  });

  it("takes the badge away when its words are cleared", async () => {
    show({ sponsor: { text: "Sponsor of Example Con", link: null, startsAt: null, endsAt: null, allowed: true } });
    type(/^Sponsor badge/, "");
    fireEvent.click(save());
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(sent()).toMatchObject({ announcement, sponsor: null });
  });

  it("says the badge is hidden while the top bar is off", () => {
    show({ announcementBar: false, sponsor: { text: "Sponsor of Example Con", link: null, startsAt: null, endsAt: null, allowed: true } });
    expect(screen.getByText("Top bar is off: no badge")).toBeTruthy();
  });

  it("has no fields with the flag off, and a saved badge goes back to the server as it came", async () => {
    vi.spyOn(features, "isOn").mockReturnValue(false);
    const sponsor = { text: "Sponsor of Example Con", link: null, startsAt: null, endsAt: null, allowed: true };
    show({ sponsor });
    expect(screen.queryByLabelText(/^Sponsor badge/)).toBeNull();
    fireEvent.click(screen.getByLabelText(/^Top bar/));
    fireEvent.click(save());
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(sent()).toMatchObject({ announcement, sponsor, announcementBar: false });
  });
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { api } from "../../lib/api";
import type { StoreEvent } from "../types";
import { EventsCard } from "./Events";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const SAVED: StoreEvent = {
  id: "ev-1",
  name: "Example Con",
  venue: null,
  link: null,
  city: null,
  start_date: null,
  end_date: null,
  booth_info: "Table 12",
  is_confirmed: false,
  is_visible: true,
  sort_order: 0,
};
type Ctx = Parameters<typeof EventsCard>[0]["ctx"];
const flash = vi.fn();
function Harness({ event }: { event: StoreEvent }) {
  const [data, setData] = useState({ events: [event] });
  return <EventsCard ctx={{ data, setData, flash, reload: vi.fn() } as unknown as Ctx} />;
}
const show = (event: Partial<StoreEvent> = {}, flag = true) => {
  vi.spyOn(features, "isOn").mockReturnValue(flag);
  render(<Harness event={{ ...SAVED, ...event }} />);
};
const type = (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
};
const sent = () => vi.mocked(api).mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);

afterEach(() => {
  cleanup();
  vi.mocked(api).mockReset();
  flash.mockReset();
  vi.restoreAllMocks();
});

describe("Admin > Homepage > Events", () => {
  it("saves the venue and the link, each only when it was the one changed", async () => {
    vi.mocked(api).mockResolvedValue({});
    show();
    type("Venue (optional)", " Genesis Centre ");
    await vi.waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
    type("Website (optional)", "https://example.com/con");
    await vi.waitFor(() => expect(flash).toHaveBeenCalledTimes(2));
    type("City", "Calgary, AB");
    await vi.waitFor(() => expect(flash).toHaveBeenCalledTimes(3));
    expect(sent()).toMatchObject([{ venue: "Genesis Centre" }, { link: "https://example.com/con" }, { city: "Calgary, AB" }]);
    expect(sent()[0]).not.toHaveProperty("link");
    expect(sent()[1]).not.toHaveProperty("venue");
    expect(sent()[2]).not.toHaveProperty("venue");
    expect(sent()[2]).not.toHaveProperty("link");
  });

  it("says why a link was refused, keeps what was typed, and tries again when the field is left", async () => {
    vi.mocked(api).mockRejectedValue(new Error("Invalid event link: the link must be an https:// address."));
    show();
    type("Website (optional)", "http://example.com");
    await vi.waitFor(() => expect(flash).toHaveBeenCalledWith("Invalid event link: the link must be an https:// address."));
    const field = screen.getByLabelText<HTMLInputElement>("Website (optional)");
    expect(field.value).toBe("http://example.com");
    fireEvent.blur(field);
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  });

  it("saves what was filled in beside a refused link, and sends only the link again", async () => {
    vi.mocked(api).mockImplementation((async (_path: string, init: RequestInit) => {
      if (String(init.body).includes("http://")) throw new Error("Invalid event link");
      return {};
    }) as typeof api);
    show();
    type("City", "Calgary, AB");
    type("Website (optional)", "http://example.com");
    type("Venue (optional)", "Genesis Centre");
    await vi.waitFor(() => expect(flash).toHaveBeenCalledWith("Invalid event link"));
    expect(sent()).toMatchObject([{ city: "Calgary, AB" }, { venue: "Genesis Centre" }, { link: "http://example.com" }]);
    expect(sent()[1]).not.toHaveProperty("link");
    type("Website (optional)", "https://example.com");
    await vi.waitFor(() => expect(flash).toHaveBeenLastCalledWith("Event saved"));
    expect(sent()).toHaveLength(4);
    expect(sent()[3]).toMatchObject({ link: "https://example.com" });
    expect(sent()[3]).not.toHaveProperty("venue");
    expect(screen.getByLabelText<HTMLInputElement>("Venue (optional)").value).toBe("Genesis Centre");
  });

  it("has neither field on a shop that does not keep them", () => {
    show({ venue: undefined, link: undefined });
    expect(screen.queryByLabelText("Venue (optional)")).toBeNull();
    expect(screen.queryByLabelText("Website (optional)")).toBeNull();
  });

  it("says what the tick does, and that a confirmed event needs a start date", () => {
    show({ is_confirmed: true });
    expect(screen.getByText(/it then shows on the Events page/)).toBeTruthy();
    expect(screen.getByText(/Give it a start date/)).toBeTruthy();
    cleanup();
    show({ is_confirmed: true }, false);
    expect(screen.getByText(/a separate list in the website's code/)).toBeTruthy();
    expect(screen.queryByText(/Give it a start date/)).toBeNull();
  });
});

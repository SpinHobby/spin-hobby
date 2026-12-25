import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoreEvent } from "../types";
import { AdEventField } from "./AdEventField";

const event = (id: string, name: string, start_date: string | null): StoreEvent => ({
  id,
  name,
  city: null,
  start_date,
  end_date: null,
  booth_info: null,
  is_confirmed: false,
  is_visible: true,
  sort_order: 0,
});
const events = [event("a", "Example Con", "2027-05-15"), event("b", "Example Market", null)];
const show = (eventId: string | null) => {
  const onSave = vi.fn();
  render(<AdEventField eventId={eventId} events={events} onSave={onSave} />);
  return onSave;
};
const field = () => screen.getByLabelText("Only for an event") as HTMLSelectElement;
const choices = () => [...field().options].map((o) => o.text);

afterEach(cleanup);

describe("the event a banner ad is tied to", () => {
  it("offers the events, and ties the ad to the one picked", () => {
    const onSave = show(null);
    expect(choices()).toEqual(["No event", "Example Con · 2027-05-15", "Example Market"]);
    expect(field().value).toBe("");
    fireEvent.change(field(), { target: { value: "b" } });
    expect(onSave).toHaveBeenCalledWith({ event_id: "b" });
  });

  it("unties the ad", () => {
    const onSave = show("a");
    expect(field().value).toBe("a");
    fireEvent.change(field(), { target: { value: "" } });
    expect(onSave).toHaveBeenCalledWith({ event_id: null });
  });

  it("keeps showing the tie to an event that was deleted", () => {
    show("gone");
    expect(field().value).toBe("gone");
    expect(choices()[1]).toBe("An event no longer in the list");
  });
});

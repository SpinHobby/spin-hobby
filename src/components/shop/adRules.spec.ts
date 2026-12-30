import { describe, expect, it } from "vitest";
import type { StoreEvent } from "../../v3/types";
import { eventHold } from "./adRules";

const event = (over: Partial<StoreEvent> = {}): StoreEvent => ({
  id: "con",
  name: "Example Con",
  city: null,
  start_date: "2027-05-15",
  end_date: "2027-05-17",
  booth_info: null,
  is_confirmed: true,
  is_visible: true,
  sort_order: 0,
  ...over,
});
const tied = { event_id: "con" };
const before = new Date("2027-05-01T18:00:00Z");
const hold = (over: Partial<StoreEvent>, now = before) => eventHold(tied, [event(over)], now);

describe("eventHold", () => {
  it.each([null, undefined])("never holds an ad tied to no event (%s)", (event_id) => {
    expect(eventHold({ event_id }, [event({ is_confirmed: false })], before)).toBeNull();
  });

  it("lets the ad show for a confirmed event, also one with no dates", () => {
    expect(hold({})).toBeNull();
    expect(hold({ start_date: null, end_date: null })).toBeNull();
  });

  it("says what the ad waits for", () => {
    expect(hold({ is_confirmed: false })).toBe("Waiting: the event is not confirmed");
    expect(hold({ is_visible: false })).toBe("Waiting: the event is hidden");
    expect(eventHold(tied, [event({ id: "other" })], before)).toBe("Waiting: its event is no longer in the list");
  });

  it("counts the event's last day as a whole day on the shop's clock", () => {
    const over = "The event is over: no longer showing";
    const lastMinute = new Date("2027-05-18T05:59:00Z"); // 23:59 on May 17 in Calgary
    const midnight = new Date("2027-05-18T06:00:00Z");
    expect(hold({}, lastMinute)).toBeNull();
    expect(hold({}, midnight)).toBe(over);
    expect(hold({ start_date: "2027-05-17", end_date: null }, lastMinute)).toBeNull();
    expect(hold({ start_date: "2027-05-17", end_date: null }, midnight)).toBe(over);
    expect(hold({ is_confirmed: false }, midnight)).toBe(over);
  });
});

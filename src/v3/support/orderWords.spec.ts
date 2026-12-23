import { describe, expect, it } from "vitest";
import { EVENT_LABEL, trackingUrl } from "./orderWords";

describe("trackingUrl", () => {
  it("opens the carrier's own tracking page", () => {
    expect(trackingUrl("Canada Post", "1 2")).toBe("https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor=1%202");
    expect(trackingUrl("UPS", "1Z9")).toBe("https://www.ups.com/track?tracknum=1Z9");
    expect(trackingUrl("USPS", "94")).toBe("https://tools.usps.com/go/TrackConfirmAction?tLabels=94");
  });

  it("is null for a carrier we have no page for, or none", () => {
    expect(trackingUrl("Local courier", "1")).toBeNull();
    expect(trackingUrl(null, "1")).toBeNull();
  });
});

describe("EVENT_LABEL", () => {
  it("has words for every step the API tells a buyer about", () => {
    // BUYER_EVENT_TYPES in the API's src/modules/orders/buyer-view.ts
    for (const type of ["created", "paid", "shipped", "pickup_ready", "picked_up", "refunded", "cancelled"])
      expect(EVENT_LABEL[type], type).toBeTruthy();
  });
});

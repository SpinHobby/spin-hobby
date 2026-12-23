import { describe, expect, it } from "vitest";
import { EVENT_LABEL, movedOn, statusWords, trackingUrl } from "./orderWords";

const paid = { status: "paid", refundedCents: 0, totalCents: 5000 };

describe("statusWords for an order paid after it was cancelled", () => {
  it("promises no packing and ends with tracking for an order that ships", () => {
    const words = statusWords({ ...paid, stage: "to_ship", delivery: "ship", afterCancel: true });
    expect(words.label).toBe("Paid");
    expect(words.next).toBe(
      "Your payment reached us after this order had been cancelled, so we're checking that we still have everything for you. " +
        "We'll email you either way: your tracking once it ships, or a full refund if something is no longer available.",
    );
  });

  it("ends with ready to collect for a pickup, and says nothing of shipping", () => {
    const { next } = statusWords({ ...paid, stage: "to_pick_up", delivery: "pickup", afterCancel: true });
    expect(next).toContain("either way: when it is ready to collect, or a full refund");
    expect(next).not.toMatch(/ships|tracking/);
  });

  it("keeps the usual words without the fact (an ordinary order, or an older API)", () => {
    const usual = "We're packing it. You'll get an email with tracking when it ships.";
    expect(statusWords({ ...paid, stage: "to_ship", afterCancel: false }).next).toBe(usual);
    expect(statusWords(paid).next).toBe(usual);
  });
});

describe("movedOn", () => {
  it("is true once an order is sent, ready, handed over, cancelled or refunded", () => {
    for (const stage of ["shipped", "ready_for_pickup", "picked_up", "cancelled", "refunded"])
      expect(movedOn({ status: "paid", stage }), stage).toBe(true);
    for (const stage of ["to_ship", "to_pick_up", "preorder"]) expect(movedOn({ status: "paid", stage }), stage).toBe(false);
  });

  it("goes by the status when the API sends no stage", () => {
    expect(movedOn({ status: "refunded" })).toBe(true);
    expect(movedOn({ status: "paid" })).toBe(false);
  });
});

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

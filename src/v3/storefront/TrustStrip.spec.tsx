import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { storeFormat } from "../format";
import { TrustStrip } from "./Storefront";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const LINE = "No duties or brokerage within Canada";
const show = (flag: boolean) => {
  vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "noDutiesLine" && flag);
  render(
    <MemoryRouter>
      <TrustStrip events={3} when="in 2026" />
    </MemoryRouter>,
  );
};

describe("TrustStrip", () => {
  it("keeps to its four facts while the no duties line is off", () => {
    show(false);
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.queryByText(LINE)).toBeNull();
  });

  it("promises tracked, not free, shipping when the shop offers none free (an amount of 0)", () => {
    const amount = storeFormat.freeShippingThresholdCents;
    storeFormat.freeShippingThresholdCents = 0;
    show(false);
    storeFormat.freeShippingThresholdCents = amount;
    screen.getByText("Tracked shipping");
    expect(screen.queryByText(/free/i)).toBeNull();
  });

  it("adds the line last, on a row of its own, when it is on", () => {
    show(true);
    const facts = screen.getAllByRole("listitem");
    expect(facts).toHaveLength(5);
    expect(facts[4].textContent).toBe(`${LINE}Orders ship from Calgary`);
    expect(facts[4].className).toBe("sf-trust__row");
  });
});

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { storeFormat } from "../format";
import { ShopFacts } from "./ShopFacts";

const originalThreshold = storeFormat.freeShippingThresholdCents;
afterEach(() => {
  cleanup();
  storeFormat.freeShippingThresholdCents = originalThreshold;
});

const show = () =>
  render(
    <MemoryRouter>
      <ShopFacts />
    </MemoryRouter>,
  );

describe("ShopFacts", () => {
  it("says the four facts, with the shop's own free-shipping amount", () => {
    storeFormat.freeShippingThresholdCents = 7550;
    show();
    expect(screen.getAllByRole("listitem").map((fact) => fact.textContent)).toEqual([
      "100% authentic",
      "Free shipping over $75.50 CAD",
      "Ships from Calgary",
      "Events",
    ]);
  });

  it("says nothing of free shipping when the shop offers none (an amount of 0)", () => {
    storeFormat.freeShippingThresholdCents = 0;
    show();
    expect(screen.getAllByRole("listitem").map((fact) => fact.textContent)).toEqual(["100% authentic", "Ships from Calgary", "Events"]);
  });

  it("leads to the events page", () => {
    show();
    expect(screen.getByRole("link", { name: "Events" }).getAttribute("href")).toBe("/events");
  });

  it("can be reached with the keyboard, so the arrow keys can move it", () => {
    show();
    expect(screen.getByRole("region", { name: "Shopping with us" }).tabIndex).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { priceFromTag } from "./priceTag";

describe("the price Gleamshelf read from the shop's own tag", () => {
  it("is the amount in the last sentence of the lookup's detail", () => {
    expect(priceFromTag("The web lookup was off. Price tag on the box: $40.00.")).toBe("40.00");
    expect(
      priceFromTag("6 of 14 pictures show this cover; nothing needed completing or recolouring. Price tag on the box: $1250.50."),
    ).toBe("1250.50");
    expect(priceFromTag("Price tag on the box: $5.00.")).toBe("5.00");
  });

  it.each([undefined, null, "", "The web lookup was off."])("is none when no tag was read (%j)", (detail) => {
    expect(priceFromTag(detail)).toBeNull();
  });

  it.each([
    "$0.00.",
    "$10000.00.",
    "$99999999.00.",
    "$40.",
    "$40.5.",
    "$40.00",
    "$-40.00.",
    "$4O.00.",
    "$NaN.",
    "¥40.00.",
    "$40.00. More.",
  ])("is none for an amount that is not a clear price (%s)", (amount) => {
    expect(priceFromTag(`The web lookup was off. Price tag on the box: ${amount}`)).toBeNull();
  });
});

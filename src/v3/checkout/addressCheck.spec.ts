import { describe, expect, it } from "vitest";
import { regionMismatch } from "./addressCheck";
import { STATES } from "./regions";
import { statesOfZip } from "./zipStates";

const us = (postalCode: string, province: string) => regionMismatch({ country: "US", province, postalCode });

describe("a US ZIP code and the state chosen", () => {
  it.each([
    ["90001", "CA"],
    ["98101", "WA"],
    ["98101-1234", "WA"],
    ["06390", "NY"], // Fishers Island, beside Connecticut's own
    ["06390", "CT"],
    ["20101", "VA"],
    ["56901", "DC"],
    ["88510", "TX"],
    ["42223", "TN"], // a post office that serves homes across the state line
    ["09012", "NY"], // military mail and prefixes not in the table are not judged
    ["00901", "FL"],
    ["98701", "OR"],
    ["9000", "WA"], // not complete yet
    ["90001", ""], // no state chosen yet
  ])("says nothing of %s in '%s'", (postalCode, province) => expect(us(postalCode, province)).toBeUndefined());

  it("names both when they disagree", () => {
    const problem = {
      field: "Not in this state",
      message: "90001 is in California, but the state chosen is Washington. Change the state, or check the ZIP code.",
    };
    expect(us("90001", "WA")).toEqual(problem);
    expect(us("90001-1234", "WA")).toEqual(problem);
    expect(us("20500", "WA")?.message).toContain("20500 is in the District of Columbia,");
  });

  it("knows a ZIP code for every state offered", () => {
    const states = new Set(Array.from({ length: 1000 }, (_, n) => statesOfZip(String(n).padStart(3, "0")) ?? []).flat());
    expect([...states].sort()).toEqual(STATES.map(([code]) => code).sort());
  });
});

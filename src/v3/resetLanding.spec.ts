import { describe, expect, it } from "vitest";
import { resetLanding } from "./resetLanding";

describe("where a password reset ends", () => {
  it("a customer goes to their account page when it is on", () => {
    expect(resetLanding("customer", true)).toEqual({ to: "/account", line: "Taking you to your account…" });
  });

  it("a customer goes to the home page when the account page is off (the live site today)", () => {
    expect(resetLanding("customer", false)).toEqual({ to: "/", line: "Taking you back to the shop…" });
  });

  it("nobody signed in is treated as a shopper, never sent to the admin", () => {
    expect(resetLanding(null, false).to).toBe("/");
    expect(resetLanding(undefined, true).to).toBe("/account");
  });

  it("staff, the owner and the accountant still go to the admin", () => {
    for (const role of ["staff", "owner", "accountant"] as const) {
      expect(resetLanding(role, true)).toEqual({ to: "/admin", line: "Taking you to the admin sign-in…" });
      expect(resetLanding(role, false).to).toBe("/admin");
    }
  });
});

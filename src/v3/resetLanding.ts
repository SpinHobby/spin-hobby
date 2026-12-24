import type { Role } from "./types";

/** Where someone goes after saving a new password, and how the "done" line names that place. */
export interface ResetLanding {
  to: string;
  line: string;
}

/**
 * A shopper (or nobody signed in) goes back to the shop: to their account page when that page is on, else to the home
 * page. Anyone above customer goes to the admin, as before. The test is "not a customer" rather than a named staff
 * role, so a role added later lands on the admin too.
 */
export function resetLanding(role: Role | null | undefined, accountOn: boolean): ResetLanding {
  if (role && role !== "customer") return { to: "/admin", line: "Taking you to the admin sign-in…" };
  return accountOn ? { to: "/account", line: "Taking you to your account…" } : { to: "/", line: "Taking you back to the shop…" };
}

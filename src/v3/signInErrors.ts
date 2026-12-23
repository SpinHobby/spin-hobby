/** A sign-in or password error from the server, in plain words (shared by the sign-in panels and the reset page). */
export function friendly(err: unknown) {
  const m = err instanceof Error ? err.message : String(err);
  if (/invalid login credentials/i.test(m)) return "Wrong email or password.";
  if (/email not confirmed/i.test(m)) return "This account isn't activated yet. Ask the store owner to confirm it.";
  if (/rate limit|too many/i.test(m) && !/sign-ups/i.test(m)) return "Too many attempts. Wait a few minutes and try again.";
  return m;
}

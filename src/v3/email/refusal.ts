/** True when the server refused a form because of the email address itself, not for a limit, a server problem or a lost connection. */
export function refusedAddress(error: unknown) {
  const { status, message } = (error ?? {}) as { status?: number; message?: string };
  return status === 400 && /\bemail\b/i.test(message ?? "");
}

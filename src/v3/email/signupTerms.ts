// The email sign-up's shared pieces: the words of consent from the server, where the form is not shown, and when a footer that
// carries it may draw. Kept apart from EmailSignup.tsx (components only) so App.tsx and both footers can use them.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { isOn } from "../../features";

/** What the server says the form must show (the words are stored with each sign-up, so they come from the server, never from here). */
export interface MailingListTerms {
  enabled: boolean;
  consent: { version: string; text: string };
}

export const TERMS_KEY = ["mailing-list", "terms"];
export const loadTerms = () => api<MailingListTerms>("/mailing-list", { unwatched: true });
export const TERMS_FRESH = 10 * 60_000;

/**
 * Asks the server for the form's words as the shop starts loading, so the footer has them when it first draws and the form doesn't
 * push the footer's last line down after the page has settled. Call it only where the flag is on.
 */
export function prefetchSignupTerms() {
  void queryClient.prefetchQuery({ queryKey: TERMS_KEY, queryFn: loadTerms, staleTime: TERMS_FRESH });
}

/**
 * Where the form is shown, as the server records it (`SOURCES` in the server's consent.ts): the shop's own footer (home, section and
 * product pages) or the footer of the plain content pages (Events, About, Help).
 */
export type SignupSource = "footer" | "content-page";

/**
 * Pages that never show the form: the confirmation page has its own "Yes, sign me up", and order status is about an order, not a
 * place to sell. (Checkout and the admin have no shop footer at all.)
 */
const NOT_ON = ["/email/", "/order-status"];
export const signupHiddenOn = (pathname: string) => NOT_ON.some((p) => pathname.startsWith(p));

/** The longest a footer waits for the form's words before it draws without them (a sleeping server can take far longer). */
const FOOTER_WAIT_MS = 3000;

/**
 * Whether a footer that carries the form may draw yet. The form is the footer's last block before its bottom line, so if it arrived
 * after the footer was on screen it would push that line down (a layout shift). Instead the footer waits until the words have
 * arrived or failed, which with prefetchSignupTerms is usually before the page itself has: nothing comes after the footer, so its
 * own late arrival moves nothing. At once with the flag off or on a page without the form; never more than FOOTER_WAIT_MS.
 */
export function useFooterReady() {
  const { pathname } = useLocation();
  const wanted = isOn("emailSignup") && !signupHiddenOn(pathname);
  const terms = useQuery({ queryKey: TERMS_KEY, queryFn: loadTerms, staleTime: TERMS_FRESH, enabled: wanted });
  const [waited, setWaited] = useState(false);
  const settled = !wanted || !terms.isPending;
  useEffect(() => {
    if (settled) return;
    const t = window.setTimeout(() => setWaited(true), FOOTER_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [settled]);
  return settled || waited;
}

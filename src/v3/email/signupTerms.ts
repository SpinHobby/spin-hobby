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

/** What a footer that carries the form decided, once: draw with the form, or draw without it for the rest of its life. */
type FooterOutcome = "form" | "none";

/**
 * Whether a footer that carries the form may draw yet (`ready`), and whether the form goes in it (`form`). The form is the footer's
 * last block before its bottom line, so if it arrived after the footer was on screen it would push that line down (a layout shift).
 * Instead the footer waits until the words have arrived, which with prefetchSignupTerms is usually before the page itself has:
 * nothing comes after the footer, so its own late arrival moves nothing. At once with the flag off or on a page without the form.
 *
 * The answer is decided once and kept (a footer that has drawn never undraws). If the words have not arrived when the request
 * fails, after FOOTER_WAIT_MS, or when a footer already on screen moves to a page that wants the form, the footer draws without the
 * form and keeps it out for as long as that footer is on screen, even if the words come later, so a late answer cannot move the
 * footer either. A failed request is not asked
 * again just because the footer or the form mounted (`retryOnMount: false`).
 */
export function useFooterReady(): { ready: boolean; form: boolean } {
  const { pathname } = useLocation();
  const wanted = isOn("emailSignup") && !signupHiddenOn(pathname);
  const terms = useQuery({
    queryKey: TERMS_KEY,
    queryFn: loadTerms,
    staleTime: TERMS_FRESH,
    enabled: wanted,
    retryOnMount: false,
  });
  const [outcome, setOutcome] = useState<FooterOutcome | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [drawn, setDrawn] = useState(!wanted);

  let decided = outcome;
  if (decided === null && wanted) {
    if (terms.data !== undefined) decided = "form";
    else if (terms.isError || timedOut || drawn) decided = "none";
  }
  // kept in state during render (React's "adjust state while rendering"), so the choice is made on the first frame that can make it
  if (decided !== outcome) setOutcome(decided);
  const ready = !wanted || decided !== null;
  if (ready && !drawn) setDrawn(true);

  const waiting = wanted && outcome === null;
  useEffect(() => {
    if (!waiting) return;
    const t = window.setTimeout(() => setTimedOut(true), FOOTER_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [waiting]);

  return { ready, form: decided === "form" };
}

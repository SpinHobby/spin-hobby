import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { Button, LinkButton, TextField } from "../../components";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { loadTerms, signupHiddenOn, TERMS_FRESH, TERMS_KEY, type SignupSource } from "./signupTerms";
import "./emailSignup.scss";

/** The same check as the server's: something@something.something, no spaces. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The one error the email box shows, short enough for the single line kept for it under the box at phone width. */
const BAD_EMAIL = "Enter an email address like name@example.com.";
/** The server's code for a refusal about the address itself. */
const EMAIL_INVALID = "EMAIL_INVALID";
/** The same refusal from a server too old to send the code: "email is required." or "Enter a valid email address.". */
const ABOUT_EMAIL = /\bemail\b/i;
/** A refusal about a field the shopper never sees ("source must be one of: …", "consentVersion is required."): written for developers,
 *  so the shopper gets the general line instead. The one the shopper can cause, "First name: up to 60 characters.", the box's own
 *  maxLength already prevents. */
const NOT_FOR_SHOPPERS = /^(source|consentVersion|website)\b/;
const TRY_LATER = "We couldn't sign you up just now. Please try again in a few minutes.";

type State = { step: "idle" } | { step: "sending" } | { step: "sent"; email: string } | { step: "failed"; message: string };

/**
 * "New arrivals and sales by email": the shop's email list sign-up (double opt-in: the server emails a link, and only that link adds
 * the address). Shows nothing until the server has said joining is open and given the words of consent, so a server with the
 * switch off (EMAIL_SIGNUP) never shows a form that would refuse. `source` records where the form was shown.
 * One form for every place it appears: the shop's footer and the content pages' footer.
 */
export function EmailSignup({ source }: { source: SignupSource }) {
  const id = useId();
  // a failed answer is not asked again just because the form mounted (a footer that draws it would otherwise loop: useFooterReady)
  const terms = useQuery({ queryKey: TERMS_KEY, queryFn: loadTerms, staleTime: TERMS_FRESH, retryOnMount: false });
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  /** The hidden field only a bot fills in (the server then sends nothing). */
  const [website, setWebsite] = useState("");
  const hiddenHere = signupHiddenOn(useLocation().pathname);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [state, setState] = useState<State>({ step: "idle" });
  /** The email box, to put the cursor back in it after a mistake. */
  const focusEmail = () => document.getElementById(`${id}-email`)?.focus();
  const sentNote = useRef<HTMLParagraphElement>(null);
  /** Set from the first click until the answer: a second click or Enter in that moment sends nothing (the button's own disabled
   *  state only arrives with the next render). */
  const inFlight = useRef(false);

  // the form is replaced by the message: move focus there so a keyboard or screen reader user lands on it
  useEffect(() => {
    if (state.step === "sent") sentNote.current?.focus();
  }, [state.step]);

  if (!terms.data?.enabled || hiddenHere) return null;
  const { consent } = terms.data;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const address = email.trim();
    if (!EMAIL.test(address)) {
      setState({ step: "idle" }); // a refusal shown from the last try no longer applies
      setFieldError(BAD_EMAIL);
      focusEmail();
      return;
    }
    setFieldError(null);
    setState({ step: "sending" });
    inFlight.current = true;
    try {
      await api("/mailing-list", {
        method: "POST",
        body: JSON.stringify({
          email: address,
          firstName: firstName.trim() || undefined,
          source,
          consentVersion: consent.version,
          website: website || undefined,
        }),
      });
      setState({ step: "sent", email: address });
    } catch (error) {
      const { status, payload, message } = error as { status?: number; payload?: { code?: string }; message?: string };
      const aboutEmail = payload?.code ? payload.code === EMAIL_INVALID : ABOUT_EMAIL.test(message ?? "");
      if (status === 400 && aboutEmail) {
        setState({ step: "idle" });
        // one plain line for the address, whatever the server's words: the error has one line of room under the box (emailSignup.scss)
        setFieldError(BAD_EMAIL);
        focusEmail();
        return;
      }
      if (status === 400) {
        // refused for something else (the form's own details): the server's words on the form's error line, the address left alone
        const words = message?.trim();
        setState({ step: "failed", message: words && !NOT_FOR_SHOPPERS.test(words) ? words : TRY_LATER });
        return;
      }
      if (payload?.code === "CONSENT_CHANGED") void queryClient.invalidateQueries({ queryKey: TERMS_KEY });
      setState({
        step: "failed",
        message:
          status === 429
            ? "Too many tries from here. Please wait a few minutes and try again."
            : payload?.code === "CONSENT_CHANGED"
              ? "The wording below was just updated. Please read it and try again."
              : TRY_LATER,
      });
    } finally {
      inFlight.current = false;
    }
  }

  if (state.step === "sent")
    return (
      <section className="email-signup" aria-labelledby={`${id}-h`}>
        <h2 className="email-signup__h" id={`${id}-h`}>
          Check your inbox
        </h2>
        <p ref={sentNote} tabIndex={-1} role="status" className="email-signup__sent">
          If {state.email} isn&apos;t on the list yet, we&apos;ve sent it a link to confirm. You&apos;re not signed up until you click it.
        </p>
        <LinkButton
          onClick={() => {
            setState({ step: "idle" });
            setEmail("");
            requestAnimationFrame(() => focusEmail());
          }}
        >
          Use a different address
        </LinkButton>
      </section>
    );

  const sending = state.step === "sending";
  return (
    <section className="email-signup" aria-labelledby={`${id}-h`}>
      <h2 className="email-signup__h" id={`${id}-h`}>
        New arrivals and sales by email
      </h2>
      <form className="email-signup__form" onSubmit={submit} noValidate>
        <div className="email-signup__fields">
          <TextField
            id={`${id}-email`}
            label="Email"
            error={fieldError}
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={fieldError ? true : undefined}
            readOnly={sending}
          />
          <TextField
            label="First name (optional)"
            name="firstName"
            autoComplete="given-name"
            maxLength={60}
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            readOnly={sending}
          />
        </div>
        {/* a trap for bots: hidden from people, screen readers and the Tab key */}
        <div className="email-signup__trap" aria-hidden="true">
          <label>
            Website
            <input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </label>
        </div>
        <div className="email-signup__send">
          <Button type="submit" variant="gold" loading={sending} aria-describedby={`${id}-consent`}>
            {sending ? "Sending…" : "Sign me up"}
          </Button>
          <p className="email-signup__consent" id={`${id}-consent`}>
            {consent.text}
          </p>
        </div>
        {/* announced as it changes: "Sending…" while waiting, then a failure (the success replaces the form) */}
        <p className="email-signup__live" role="status" aria-live="polite">
          {sending ? "Sending your sign-up…" : ""}
        </p>
        {state.step === "failed" && (
          <p className="email-signup__error" role="alert">
            {state.message}
          </p>
        )}
      </form>
    </section>
  );
}

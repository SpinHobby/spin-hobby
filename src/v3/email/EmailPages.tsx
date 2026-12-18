import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import "../../components/styles/tokens.scss";
import "../support/support.scss";
import { Button } from "../../components";
import { api } from "../../lib/api";
import { useDocumentHead } from "../seo";

type Step = "ready" | "working" | "done" | { failed: string };

/**
 * One step from an email's link: a heading, what pressing the button does, the button, then the answer. The button is a deliberate
 * step on purpose: mail scanners open links in emails, and a link that acted on its own would confirm or unsubscribe for them.
 */
function LinkStep({
  title,
  path,
  lead,
  action,
  run,
  done,
}: {
  title: string;
  path: string;
  lead: string;
  action: string;
  run: (token: string) => Promise<unknown>;
  done: { title: string; body: ReactNode };
}) {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [step, setStep] = useState<Step>("ready");
  const answer = useRef<HTMLHeadingElement>(null);
  useDocumentHead({ title: `${title} | Spin Hobby`, description: lead, path, noindex: true });
  // the answer replaces the button: move focus to its heading so it is read out
  useEffect(() => {
    if (step === "done" || typeof step === "object") answer.current?.focus();
  }, [step]);

  async function go() {
    setStep("working");
    try {
      await run(token);
      setStep("done");
    } catch (error) {
      setStep({ failed: (error as Error).message || "Something went wrong. Please try again in a few minutes." });
    }
  }

  return (
    <main className="sp-wrap">
      {step === "done" ? (
        <>
          <h1 ref={answer} tabIndex={-1}>
            {done.title}
          </h1>
          <div className="sp-card" role="status">
            {done.body}
          </div>
        </>
      ) : typeof step === "object" ? (
        <>
          <h1 ref={answer} tabIndex={-1}>
            That didn&apos;t work
          </h1>
          <div className="sp-card" role="alert">
            <p>{step.failed}</p>
            <p className="sp-hint">
              You can sign up again with the form at the bottom of this page, or <Link to="/support">ask us for help</Link>.
            </p>
          </div>
        </>
      ) : !token ? (
        <>
          <h1>Link not recognised</h1>
          <div className="sp-card">
            <p>This link is incomplete. Open it again from the email, or copy the whole address into your browser.</p>
          </div>
        </>
      ) : (
        <>
          <h1>{title}</h1>
          <div className="sp-card">
            <p className="sp-lead">{lead}</p>
            <Button onClick={go} loading={step === "working"}>
              {step === "working" ? "One moment…" : action}
            </Button>
          </div>
        </>
      )}
    </main>
  );
}

/** /email/confirm?token=…: the confirmation email's button lands here (double opt-in). */
export function ConfirmEmailPage() {
  return (
    <LinkStep
      title="Confirm your sign-up"
      path="/email/confirm"
      lead="Press the button to get emails about new arrivals, restocks and sales from Spin Hobby. You can unsubscribe at any time with the link in every email."
      action="Yes, sign me up"
      run={(token) => api("/mailing-list/confirm", { method: "POST", body: JSON.stringify({ token }) })}
      done={{
        title: "You're on the list",
        body: (
          <>
            <p>Thanks! We&apos;ve sent you a short welcome email. Most of what we sell is one of a kind, so the list hears first.</p>
            <p>
              <Link to="/new-arrivals">See what just came in</Link>
            </p>
          </>
        ),
      }}
    />
  );
}

/** /email/unsubscribe?token=…: every list email's Unsubscribe link (through the API's /mailing-list/stop) lands here. */
export function UnsubscribePage() {
  return (
    <LinkStep
      title="Unsubscribe from Spin Hobby news?"
      path="/email/unsubscribe"
      lead="You'll stop getting emails about new arrivals and sales. Emails about your orders still come."
      action="Unsubscribe"
      run={(token) => api(`/mailing-list/stop?token=${encodeURIComponent(token)}`, { method: "POST" })}
      done={{
        title: "You're unsubscribed",
        body: (
          <>
            <p>You won&apos;t get these emails from us any more.</p>
            <p className="sp-hint">Changed your mind? Sign up again with the form at the bottom of this page.</p>
          </>
        ),
      }}
    />
  );
}

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button, TextareaField, TextField } from "../../components";
import { api, getSession } from "../../lib/api";
import { SUPPORT_EMAIL } from "../links";

/** What the form needs to know about a topic (TOPICS in Support.tsx). */
export interface FormTopic {
  key: "order" | "preorder" | "shipping" | "damaged" | "other";
  /** The label over the message. */
  ask: string;
  /** One more line about what to write or send. */
  note?: string;
}

/** The same rules as the server's (contact.dto.ts). */
const EMAIL = /^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+\.[^\s@,;:<>()[\]"\\]+$/;
const MIN = 10;
const MAX = 3000;
/** The server refuses a form sent sooner than this after it opened; a quick writer's message simply waits out the rest. */
const OPEN_AT_LEAST_MS = 3200;

type Field = "email" | "orderNumber" | "name" | "message";
/** Top to bottom, as on the page: the first one with a problem gets the cursor. */
const FIELDS: Field[] = ["email", "orderNumber", "name", "message"];
const FIELD_OF_CODE: Record<string, Field> = {
  EMAIL_INVALID: "email",
  ORDER_NUMBER_INVALID: "orderNumber",
  NAME_INVALID: "name",
  MESSAGE_INVALID: "message",
};
/** Refusals that another press cannot change today: the message then gives only the shop's email address. */
const EMAIL_INSTEAD = ["CONTACT_BUSY", "CONTACT_FORM_OFF", "CONTACT_REFUSED"];
/** What is said, before the email address, when the message was not sent. */
const NOT_SENT = {
  failed: "We couldn't send your message. What you wrote is still here. Try again, or email us at ",
  "too-many": "That's a lot of messages in a short time. What you wrote is still here. Try again in an hour, or email us at ",
  "email-instead": "We can't take messages here right now. What you wrote is still here. Please email us at ",
};
const ERRORS: Record<Field, string> = {
  email: "Enter an email address like name@example.com.",
  orderNumber: "Enter only the number, like 123.",
  name: "Use up to 80 characters.",
  message: `Write at least ${MIN} characters.`,
};

/** The message as it is sent and counted: no spaces or empty lines around it. */
const clean = (v: string) => v.replace(/\r\n?/g, "\n").trim();

function problems(values: Record<Field, string>): Partial<Record<Field, string>> {
  const found: Partial<Record<Field, string>> = {};
  const email = values.email.trim();
  if (!EMAIL.test(email) || email.length > 254) found.email = ERRORS.email;
  const order = values.orderNumber.trim();
  if (order && !(/^#?\s*\d{1,10}$/.test(order) && Number(order.replace(/\D/g, "")) > 0)) found.orderNumber = ERRORS.orderNumber;
  if (values.name.trim().length > 80) found.name = ERRORS.name;
  const length = clean(values.message).length;
  if (length < MIN) found.message = ERRORS.message;
  else if (length > MAX) found.message = `Use up to 3,000 characters (now ${length.toLocaleString("en-CA")}).`;
  return found;
}

/**
 * The contact form on /support (flag contactForm): one message to the shop, which answers by email. It says "we have your message" only
 * once the server has it; after any failure what was typed stays, next to a link to the shop's email address.
 */
export default function ContactForm({
  topic,
  orderNumber,
  productId,
  mailHref,
  onSent,
}: {
  topic: FormTopic;
  /** The order number to start with (from /order-status). */
  orderNumber: string;
  /** The product the message is about (an item without a price). */
  productId: string | null;
  /** The mailto link offered when the message could not be sent. */
  mailHref: string;
  onSent: () => void;
}) {
  const id = useId();
  const [values, setValues] = useState<Record<Field, string>>(() => ({
    email: getSession()?.user.email ?? "",
    orderNumber,
    name: "",
    message: "",
  }));
  /** The hidden field that only a program fills in. */
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [state, setState] = useState<"idle" | "sending" | "sent" | keyof typeof NOT_SENT>("idle");
  /** Set from the first press until the answer, so a second press sends nothing (the button is only disabled by the next render). */
  const inFlight = useRef(false);
  const openedAt = useRef(0);
  const result = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    openedAt.current = performance.now();
  }, []);
  // the form is gone: put the keyboard and the screen reader on the message in its place
  useEffect(() => {
    if (state === "sent") result.current?.focus();
  }, [state]);

  const set = (field: Field) => (e: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [field]: e.target.value }));
    if (errors[field]) setErrors((all) => ({ ...all, [field]: undefined }));
  };
  const refuse = (found: Partial<Record<Field, string>>) => {
    setErrors(found);
    setState("idle");
    const first = FIELDS.find((f) => found[f]);
    if (first) document.getElementById(`${id}-${first}`)?.focus();
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const found = problems(values);
    if (Object.keys(found).length) return refuse(found);
    inFlight.current = true;
    setErrors({});
    setState("sending");
    try {
      const left = OPEN_AT_LEAST_MS - (performance.now() - openedAt.current);
      if (left > 0) await new Promise((done) => setTimeout(done, left));
      await api("/contact", {
        method: "POST",
        body: JSON.stringify({
          topic: topic.key,
          email: values.email.trim(),
          orderNumber: values.orderNumber.trim() || undefined,
          name: values.name.trim() || undefined,
          productId: productId || undefined,
          message: clean(values.message),
          website: website || undefined,
          openMs: Math.round(performance.now() - openedAt.current),
        }),
      });
      setState("sent");
      onSent();
    } catch (error) {
      const { status, payload } = error as { status?: number; payload?: { code?: string } };
      const code = payload?.code ?? "";
      const field = FIELD_OF_CODE[code];
      if (field) refuse({ [field]: ERRORS[field] });
      else setState(EMAIL_INSTEAD.includes(code) ? "email-instead" : status === 429 ? "too-many" : "failed");
    } finally {
      inFlight.current = false;
    }
  }

  const sending = state === "sending";
  const noteId = `${id}-note`;
  const box = (field: Field) => ({
    id: `${id}-${field}`,
    name: field,
    value: values[field],
    onChange: set(field),
    error: errors[field],
    readOnly: sending,
  });
  return (
    <div className="sp-contact">
      {state !== "sent" && (
        <form className="sp-contact__form" onSubmit={submit} noValidate aria-label="Write to us">
          {productId && (
            <p>
              Your message will be about <Link to={`/product/${encodeURIComponent(productId)}`}>the product you were looking at</Link>.
            </p>
          )}
          <TextField {...box("email")} label="Your email" type="email" autoComplete="email" inputMode="email" required />
          <div className="sp-contact__row">
            <TextField {...box("orderNumber")} label="Order number (optional)" inputMode="numeric" autoComplete="off" />
            <TextField {...box("name")} label="Name (optional)" autoComplete="name" />
          </div>
          <TextareaField {...box("message")} label={topic.ask} rows={6} required aria-describedby={topic.note ? noteId : undefined} />
          {topic.note && <p id={noteId}>{topic.note}</p>}
          <div className="sp-contact__trap" aria-hidden="true">
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </label>
          </div>
          <Button type="submit" variant="gold" loading={sending}>
            {sending ? "Sending…" : "Send message"}
          </Button>
        </form>
      )}
      {/* always here, so a screen reader says each change of it */}
      <p className="sp-contact__result" role="status" aria-live="polite" ref={result} tabIndex={-1}>
        {state === "sent" && <>Thank you. We have your message and will answer at {values.email.trim()}.</>}
        {state in NOT_SENT && (
          <>
            {NOT_SENT[state as keyof typeof NOT_SENT]}
            <a href={mailHref}>{SUPPORT_EMAIL}</a>.
          </>
        )}
      </p>
    </div>
  );
}

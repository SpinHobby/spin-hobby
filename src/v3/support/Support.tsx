import { useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import "../../components/styles/tokens.scss";
import "./support.scss";
import { LinkButton } from "../../components";
import { isOn } from "../../features";
import { handlingLabel, price, storeFormat } from "../format";
import { DISCORD_URL, EBAY_URL, INSTAGRAM_URL, SHOW_EBAY_STORE, SUPPORT_EMAIL } from "../links";
import { useDocumentHead } from "../seo";
import { hashTarget } from "../storefront/keepPlace.js";
import { useStoreConfig } from "../storeConfig";
import ContactForm, { type FormTopic } from "./ContactForm";

/**
 * Topic buttons open the contact form (flag contactForm), or else the visitor's mail app with a ready subject line and a prompt for the
 * details we need. The form asks for the same details: in its own fields, and `ask` and `note` for the rest. `key` is what the server
 * calls the topic (TOPICS in its contact.dto.ts).
 */
const TOPICS: (FormTopic & { label: string; subject: string; body: string })[] = [
  {
    key: "order",
    label: "Order question",
    subject: "Order question",
    body: "Order number:\nEmail used at checkout:\n\nHow can we help?\n",
    ask: "How can we help?",
    note: "For an order, use the email from checkout.",
  },
  {
    key: "preorder",
    label: "Pre-order",
    subject: "Pre-order question",
    body: "Item:\nOrder number (if you have one):\n\nHow can we help?\n",
    ask: "Which item, and how can we help?",
  },
  {
    key: "shipping",
    label: "Shipping",
    subject: "Shipping question",
    body: "Order number (if you have one):\nShip-to country and province/state:\n\nHow can we help?\n",
    ask: "How can we help?",
    note: "Include the ship-to country and province or state.",
  },
  {
    key: "damaged",
    label: "Damaged or wrong item",
    subject: "Problem with my order",
    body: "Order number:\n\nWhat arrived? Please attach photos of the item and the packaging.\n",
    ask: "What arrived?",
    note: "You can send photos of the item and the packaging by replying to our answer.",
  },
  { key: "other", label: "Something else", subject: "Question for Spin Hobby", body: "", ask: "How can we help?" },
];

const mailto = (subject: string, body = "") =>
  `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ""}`;

export default function Support() {
  const { hash, pathname, search } = useLocation();
  const form = isOn("contactForm");
  const params = new URLSearchParams(search);
  // /support?topic=order&order=123 (from the order status page) or ?topic=other&product=... (an item without a price) opens the form
  const [topic, setTopic] = useState(() => TOPICS.find((t) => t.key === params.get("topic")) ?? null);
  const contact = useRef<HTMLElement>(null);
  /** A new form after a message was sent: pressing a topic again starts an empty one. */
  const [round, setRound] = useState(0);
  const sent = useRef(false);
  const write = (t: (typeof TOPICS)[number]) => {
    if (sent.current) setRound((n) => n + 1);
    sent.current = false;
    setTopic(t);
  };
  /** "Email us" inside an answer: the form further up the page (flag on), or the visitor's mail app. */
  const emailUs = (t: (typeof TOPICS)[number], subject: string) =>
    form ? (
      <LinkButton
        className="sp-write"
        onClick={() => {
          write(t);
          contact.current?.scrollIntoView({ block: "start" });
          contact.current?.focus({ preventScroll: true });
        }}
      >
        Write to us
      </LinkButton>
    ) : (
      <a href={mailto(subject, t.body)}>Email us</a>
    );
  const config = useStoreConfig();

  useDocumentHead({
    title: "Help & Support | Spin Hobby",
    description: "Contact Spin Hobby and find answers on shipping, pre-orders, order status, returns and restock alerts.",
    path: pathname,
  });

  // Footer links point at /support#shipping etc.: open that answer and bring it into view.
  // A layout effect, so Back to a place already seen (SiteLayout) comes after it. Without a #place, SiteLayout opens the page at its top.
  useLayoutEffect(() => {
    if (!hash) return;
    const id = hashTarget(hash); // null for a hash that cannot be decoded (/support#%E0%A4): the page opens at the top
    const target = id ? document.getElementById(id) : null;
    if (!target) {
      window.scrollTo({ top: 0 });
      return;
    }
    if (target instanceof HTMLDetailsElement) target.open = true;
    target.scrollIntoView({ block: "start" });
  }, [hash]);

  const shipping = config
    ? `Standard shipping is ${price(config.shippingStandardCents)} and express is ${price(config.shippingExpressCents)}. ${config.freeShippingThresholdCents > 0 ? `Orders of ${price(config.freeShippingThresholdCents)} or more ship free. ` : ""}All prices are in CAD (you can browse in USD, but you're charged in CAD).`
    : "Shipping costs are shown in your cart before you pay.";

  return (
    <>
      <main className="sp-wrap">
        <Link to="/" className="sp-back">
          ← Back to the store
        </Link>
        <h1>Help &amp; support</h1>
        <p className="sp-lead">
          Questions about an order, a pre-order or a product? {form ? "Write to us" : "Email us"} and we'll get back to you.
        </p>

        <section id="contact" className="sp-card" aria-labelledby="sp-contact" ref={contact} tabIndex={form ? -1 : undefined}>
          <h2 id="sp-contact">Contact us</h2>
          <a className="sp-email" href={mailto("Question for Spin Hobby")}>
            {SUPPORT_EMAIL}
          </a>
          <p className="sp-hint">
            {form
              ? "Pick a topic to write to us here, or email us at the address above. For order questions, include your order number."
              : "Pick a topic and your mail app opens with the details we usually need. For order questions, include your order number."}
          </p>
          <div className="sp-topics">
            {TOPICS.map((t) =>
              form ? (
                <button key={t.label} type="button" className="sp-chip" aria-pressed={topic === t} onClick={() => write(t)}>
                  {t.label}
                </button>
              ) : (
                <a key={t.label} className="sp-chip" href={mailto(t.subject, t.body)}>
                  {t.label}
                </a>
              ),
            )}
          </div>
          {form && topic && (
            <ContactForm
              key={round}
              topic={topic}
              orderNumber={params.get("order")?.replace(/\D/g, "") ?? ""}
              productId={/^[\w-]{1,120}$/.exec(params.get("product") ?? "")?.[0] ?? null}
              mailHref={mailto(topic.subject)}
              onSent={() => (sent.current = true)}
            />
          )}
        </section>

        <section className="sp-card" aria-labelledby="sp-elsewhere">
          <h2 id="sp-elsewhere">Find us elsewhere</h2>
          <ul className="sp-links">
            <li>
              <a href={DISCORD_URL} target="_blank" rel="noreferrer">
                Discord
              </a>
              <span>Join our community and chat with fellow fans</span>
            </li>
            <li>
              <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer">
                Instagram
              </a>
              <span>New arrivals and convention updates</span>
            </li>
            {SHOW_EBAY_STORE && (
              <li>
                <a href={EBAY_URL} target="_blank" rel="noreferrer">
                  eBay store ↗
                </a>
                <span>Our listings on eBay Canada</span>
              </li>
            )}
            <li>
              <Link to="/events">Events</Link>
              <span>Conventions where you can meet us in person</span>
            </li>
          </ul>
        </section>

        <h2 className="sp-h2">Quick answers</h2>
        <div className="sp-faq">
          <details id="shipping">
            <summary>Where do you ship, and what does it cost?</summary>
            <p>We ship across Canada and to the United States. {shipping}</p>
            <p>
              For US orders, the destination country may charge duties or import taxes on arrival; those aren&apos;t included in what you
              pay us. See section 5 of our <Link to="/legal/terms">Terms of Service</Link>.
            </p>
          </details>
          <details id="order-status">
            <summary>When will my order ship, and how do I track it?</summary>
            <p>In-stock orders are packed within {handlingLabel()}. When your order ships we email you the carrier and tracking number.</p>
            <p>
              <Link to="/order-status">Check your order status</Link> any time with your order number and the email you used at checkout.
              Can&apos;t find your order number? {emailUs(TOPICS[0], "Order status")}.
            </p>
          </details>
          <details id="preorders">
            <summary>How do pre-orders work?</summary>
            <p>
              Pre-orders are charged when you check out and ship as soon as the item arrives; we email you when it&apos;s on its way.
              Release dates are set by the maker and can move, so treat them as estimates.
            </p>
            <p>
              Cancellation terms for pre-orders are in section 6 of our <Link to="/legal/terms">Terms of Service</Link>.
            </p>
          </details>
          <details id="restock">
            <summary>An item is sold out. Will it come back?</summary>
            <p>
              Open the product and choose <b>Notify me</b>. Enter your email and we&apos;ll let you know when it&apos;s back in stock.
            </p>
          </details>
          <details id="returns">
            <summary>My item arrived damaged or isn&apos;t what I ordered</summary>
            <p>
              We&apos;re sorry about that! {emailUs(TOPICS[3], "Problem with my order")} within 14 days of delivery with your order number
              and photos of the item and packaging, and we&apos;ll work out a replacement or refund. We don&apos;t take returns for a change
              of mind. Our full returns terms are in section 6 of the <Link to="/legal/terms">Terms of Service</Link>.
            </p>
          </details>
          <details id="payment">
            <summary>Is paying on the site safe?</summary>
            <p>
              Payments are handled by {storeFormat.paypal ? "Square and PayPal" : "Square"}. Your card details go straight to{" "}
              {storeFormat.paypal ? "them" : "Square"} and are never stored on our servers. More in our{" "}
              <Link to="/legal/privacy">Privacy Policy</Link>.
            </p>
          </details>
        </div>
      </main>
    </>
  );
}

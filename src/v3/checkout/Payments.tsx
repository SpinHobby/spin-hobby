import { useEffect, useRef, useState } from "react";
import { ENVIRONMENT, isOn } from "../../features";
import { PayPalButtons, PayPalScriptProvider } from "@paypal/react-paypal-js";

export interface CheckoutConfig {
  /** `test`: a local copy of the shop with no payment keys (a test payment, no money). */
  provider: "paypal" | "square" | "test";
  paypalClientId: string | null;
  paypalEnv: "live" | "sandbox";
  squareApplicationId: string | null;
  squareLocationId: string | null;
  squareEnv: "production" | "sandbox";
  shippingStandardCents: number;
  shippingExpressCents: number;
  freeShippingThresholdCents: number;
  handlingDaysMin?: number;
  handlingDaysMax?: number;
}

export function PayPalPay({
  clientId,
  disabled,
  charging,
  onPress,
  createOrder,
  onApprove,
  onCancel,
  onError,
}: {
  clientId: string;
  disabled: boolean;
  /** The approved payment is being taken: the buttons are off, and say so, until it has answered. */
  charging: boolean;
  /** One of the buttons was pressed: false keeps the PayPal window closed, and no order is asked for. */
  onPress: () => boolean;
  createOrder: () => Promise<string>;
  onApprove: (paypalOrderId: string) => Promise<void>;
  /** The shopper closed the PayPal window without paying. */
  onCancel: () => void;
  onError: (message: string) => void;
}) {
  const off = disabled || charging;
  return (
    <PayPalScriptProvider options={{ clientId, currency: "CAD", intent: "capture", components: "buttons" }}>
      <PayPalButtons
        style={{ layout: "vertical", shape: "rect", label: "pay", height: 46 }}
        disabled={off}
        // no forceReRender: the buttons are drawn once, and always call the callbacks of the latest render (Payments.spec.tsx)
        // PayPal still reports a press on buttons that are off: like any button that is off, it does nothing
        onClick={(_data, actions) => (!off && onPress() ? actions.resolve() : actions.reject())}
        createOrder={() => createOrder()}
        onApprove={(data) => onApprove(data.orderID)}
        onCancel={() => onCancel()}
        onError={(err) => onError(err instanceof Error ? err.message : "PayPal couldn't complete the payment.")}
      />
      {/* on the page from the start and empty, so the words put into it are announced */}
      <div role="status">{charging && <p className="co-note co-hint">Processing your payment…</p>}</div>
    </PayPalScriptProvider>
  );
}

// Minimal typings for the Square Web Payments SDK.
type TokenResult = { status: string; token?: string; errors?: { message: string }[] };
type SquareCard = {
  attach: (selector: string) => Promise<void>;
  tokenize: () => Promise<TokenResult>;
  destroy: () => Promise<void>;
};
/** Apple Pay, Google Pay or Afterpay: the shopper confirms in their own sheet or popup, so no card form and no 3-D Secure step. */
type SquareWallet = {
  attach?: (selector: string, options?: Record<string, string>) => Promise<void>;
  /** Afterpay only: "or 4 interest-free payments of $X" under the button. */
  attachMessage?: (selector: string, options?: Record<string, string>) => Promise<void>;
  tokenize: () => Promise<TokenResult>;
  destroy?: () => Promise<void>;
};
type PaymentRequest = { update: (changes: { total: { amount: string; label: string } }) => unknown };
type SquarePayments = {
  card: () => Promise<SquareCard>;
  verifyBuyer: (token: string, details: unknown) => Promise<{ token?: string } | undefined>;
  paymentRequest: (options: unknown) => PaymentRequest;
  applePay: (request: PaymentRequest) => Promise<SquareWallet>;
  googlePay: (request: PaymentRequest) => Promise<SquareWallet>;
  afterpayClearpay: (request: PaymentRequest) => Promise<SquareWallet>;
};
const squareSdk = () => (window as unknown as { Square?: { payments: (appId: string, locationId: string) => SquarePayments } }).Square;

/** The total the wallet sheet shows; kept in step with the quote. */
const walletTotal = (cents: number) => ({ amount: (Math.max(cents, 0) / 100).toFixed(2), label: "Spin Hobby" });

/** The shopper closed the Apple Pay, Google Pay or Afterpay sheet: not an error worth showing. */
// eslint-disable-next-line react-refresh/only-export-components -- an error type the checkout catches; it lives beside the buttons that throw it
export class WalletCancelled extends Error {
  constructor() {
    super("Payment cancelled.");
  }
}

const BANK_CHECK_STOPPED = "Your bank's check wasn't completed, so you haven't been charged. Try again, or use another card.";

async function walletToken(wallet: SquareWallet) {
  const result = await wallet.tokenize();
  if (result.status === "Cancel" || result.status === "Abort") throw new WalletCancelled();
  if (result.status !== "OK" || !result.token) throw new Error(result.errors?.[0]?.message ?? "The wallet couldn't complete the payment.");
  return { sourceId: result.token };
}
const LOAD_FAILED = "Couldn't load the payment form.";

/** Square's script while it is being downloaded, by address: every checkout opened meanwhile waits for the same download. */
const loading = new Map<string, Promise<void>>();

/** Loads Square's script once. After a failure nothing of it is left, so the next call downloads it again. */
function loadSquare(src: string): Promise<void> {
  const underWay = loading.get(src);
  if (underWay) return underWay;
  const earlier = document.querySelector(`script[src="${src}"]`);
  if (earlier && squareSdk()) return Promise.resolve();
  earlier?.remove(); // it ended without bringing Square's code
  const load = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => {
      loading.delete(src);
      resolve();
    };
    s.onerror = () => {
      loading.delete(src);
      s.remove();
      reject(new Error(LOAD_FAILED));
    };
    document.head.appendChild(s);
  });
  loading.set(src, load);
  return load;
}

export function SquarePay({
  config,
  disabled,
  repricing,
  describedBy,
  amountLabel,
  amountCents,
  onMethods,
  billing,
  pay,
  onError,
}: {
  config: CheckoutConfig;
  disabled: boolean;
  /** Paying is off only until the fresh totals are in: the button says so. */
  repricing: boolean;
  /** The id of what says why paying is off (an earlier payment being checked, details missing), for screen readers. */
  describedBy?: string;
  amountLabel: string;
  /** The order total in cents (null until the quote is in), shown on the Apple Pay / Google Pay sheet. */
  amountCents: number | null;
  /** Told which of Apple Pay, Google Pay and Afterpay this shopper can use, for the "accepted" list. */
  onMethods?: (names: string[]) => void;
  /** The billing details of the order, for the bank's check; a pickup order has no address. */
  billing: {
    givenName: string;
    familyName: string;
    email: string;
    phone?: string;
    countryCode?: string;
    state?: string;
    city?: string;
    postalCode?: string;
    addressLines?: string[];
  };
  pay: (tokenize: (amountCents: number) => Promise<{ sourceId: string; verificationToken?: string }>) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [ready, setReady] = useState(false);
  // the form couldn't be loaded: "Try again" takes its place, and each press raises `attempt`, which sets it up again
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<SquareCard | null>(null);
  const paymentsRef = useRef<SquarePayments | null>(null);
  const requestRef = useRef<PaymentRequest | null>(null);
  const [wallets, setWallets] = useState<{ apple?: SquareWallet; google?: SquareWallet; afterpay?: SquareWallet }>({});
  const amountRef = useRef(amountCents);
  amountRef.current = amountCents;

  useEffect(() => {
    let cancelled = false;
    const made: SquareWallet[] = [];
    const src =
      config.squareEnv === "production" ? "https://web.squarecdn.com/v1/square.js" : "https://sandbox.web.squarecdn.com/v1/square.js";
    (async () => {
      if (!config.squareApplicationId || !config.squareLocationId) return onError("Card payments aren't configured yet.");
      try {
        await loadSquare(src);
        if (cancelled) return;
        const sdk = squareSdk();
        if (!sdk) throw new Error(LOAD_FAILED);
        const payments = sdk.payments(config.squareApplicationId, config.squareLocationId);
        const card = await payments.card();
        if (cancelled) {
          card.destroy();
          return;
        }
        await card.attach("#sq-card");
        if (cancelled) {
          void card.destroy();
          return;
        }
        paymentsRef.current = payments;
        cardRef.current = card;
        setReady(true);
        // Wallets show only where they work: Apple Pay in Safari on an Apple device (once the domain is registered with Square),
        // Google Pay in Chrome and on Android. Either may refuse; the card form stays.
        const request = payments.paymentRequest({
          countryCode: "CA",
          currencyCode: "CAD",
          total: walletTotal(amountRef.current ?? 0),
        });
        requestRef.current = request;
        // Afterpay (pay in 4): only with its feature switch on (src/features.ts, off for now), where Square has it turned on for the
        // shop, and only for totals Afterpay accepts
        const [apple, google, afterpay] = await Promise.all([
          payments.applePay(request).catch(() => undefined),
          payments.googlePay(request).catch(() => undefined),
          isOn("afterpay") ? payments.afterpayClearpay(request).catch(() => undefined) : undefined,
        ]);
        for (const w of [apple, google, afterpay]) if (w) made.push(w);
        if (cancelled) return;
        if (google) {
          setWallets((w) => ({ ...w, google }));
          // the container is in the page from the first render, so Square can draw its button into it
          await google.attach?.("#sq-gpay", { buttonColor: "black", buttonType: "long", buttonSizeMode: "fill" }).catch(() => {
            setWallets((w) => ({ ...w, google: undefined }));
          });
        }
        if (apple) setWallets((w) => ({ ...w, apple }));
        if (afterpay) {
          setWallets((w) => ({ ...w, afterpay }));
          try {
            await afterpay.attach?.("#sq-afterpay");
            await afterpay.attachMessage?.("#sq-afterpay-note");
          } catch {
            setWallets((w) => ({ ...w, afterpay: undefined }));
          }
        }
      } catch (e) {
        if (cancelled) return; // the page was left, or the form is being set up again
        setFailed(!cardRef.current);
        onError(e instanceof Error ? e.message : LOAD_FAILED);
      }
    })();
    return () => {
      cancelled = true;
      setReady(false);
      cardRef.current?.destroy();
      cardRef.current = null;
      for (const w of made) void w.destroy?.();
      setWallets({});
    };
  }, [config.squareApplicationId, config.squareLocationId, config.squareEnv, onError, attempt]);

  const tryAgain = () => {
    setFailed(false);
    onError(""); // the message that the form couldn't be loaded
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    if (amountCents != null) requestRef.current?.update({ total: walletTotal(amountCents) });
  }, [amountCents]);

  const submit = async () => {
    if (!cardRef.current || !paymentsRef.current) return;
    setBusy(true);
    try {
      await pay(async (amountCents) => {
        const result = await cardRef.current!.tokenize();
        if (result.status !== "OK" || !result.token) throw new Error(result.errors?.[0]?.message ?? "Check your card details.");
        // the bank's check (3-D Secure): one that is closed, failed or broken off stops here, before any order is made
        const verified = await paymentsRef
          .current!.verifyBuyer(result.token, {
            amount: (amountCents / 100).toFixed(2),
            currencyCode: "CAD",
            intent: "CHARGE",
            billingContact: billing,
          })
          .catch((e: unknown) => {
            const { name, message } = (e ?? {}) as { name?: string; message?: string };
            console.warn("Square verifyBuyer:", name, message); // which of Square's errors it was, nothing of the card or buyer
            throw new Error(BANK_CHECK_STOPPED);
          });
        // an answer without a token: this card needs no check
        return { sourceId: result.token, verificationToken: verified?.token };
      });
    } finally {
      setBusy(false);
    }
  };

  /** Apple Pay must open its sheet in the click itself, so nothing is awaited before `tokenize` runs. */
  const payWithWallet = (wallet: SquareWallet) => {
    if (disabled || busy) return;
    setBusy(true);
    void pay(async (cents) => {
      requestRef.current?.update({ total: walletTotal(cents) });
      return walletToken(wallet);
    }).finally(() => setBusy(false));
  };

  const hasWallet = Boolean(wallets.apple || wallets.google || wallets.afterpay);
  const methods = [wallets.apple && "Apple Pay", wallets.google && "Google Pay", wallets.afterpay && "Afterpay"].filter(Boolean).join(",");
  useEffect(() => onMethods?.(methods ? methods.split(",") : []), [methods, onMethods]);

  return (
    <div className="co-square">
      <div className="co-wallets" data-disabled={disabled || busy ? "" : undefined} hidden={!hasWallet}>
        {wallets.apple && (
          <button
            type="button"
            className="co-wallet co-wallet--apple"
            aria-label={`Pay ${amountLabel} with Apple Pay`}
            aria-describedby={describedBy}
            disabled={disabled || busy}
            onClick={() => payWithWallet(wallets.apple!)}
          />
        )}
        {/* Square draws the Google Pay button in here */}
        <div
          id="sq-gpay"
          className="co-wallet co-wallet--google"
          hidden={!wallets.google}
          onClick={() => wallets.google && payWithWallet(wallets.google)}
        />
        {/* and the Afterpay button, with its "4 payments of" line */}
        <div
          id="sq-afterpay"
          className="co-wallet co-wallet--afterpay"
          hidden={!wallets.afterpay}
          onClick={() => wallets.afterpay && payWithWallet(wallets.afterpay)}
        />
        <div id="sq-afterpay-note" className="co-afterpay-note" hidden={!wallets.afterpay} />
      </div>
      {hasWallet && (
        <p className="co-or">
          <span>or pay by card</span>
        </p>
      )}
      {ENVIRONMENT === "local" && config.squareEnv === "sandbox" && <SandboxTestCard />}
      <div id="sq-card" className="co-square__card" />
      {failed ? (
        <button type="button" className="sh-btn sh-btn--ghost" onClick={tryAgain}>
          Try again
        </button>
      ) : (
        !ready && <div className="sh-skeleton" style={{ height: 48 }} />
      )}
      <button
        type="button"
        className="sh-btn co-pay-btn"
        disabled={disabled || !ready || busy}
        aria-describedby={describedBy}
        onClick={submit}
      >
        {busy ? "Processing…" : repricing && ready ? "Updating totals…" : `Pay ${amountLabel}`}
      </button>
    </div>
  );
}

/**
 * Local only (npm run dev with Square's sandbox keys): Square's published test card, each value with a Copy button. Square's card
 * boxes are its own locked frame, so no page can type into them; copy and paste is the closest. Never shown on staging or live.
 */
const TEST_CARD: [string, string][] = [
  ["Card number", "4111 1111 1111 1111"],
  ["Expiry", "12/30"],
  ["CVV", "111"],
  ["ZIP", "12345"],
];
function SandboxTestCard() {
  const [copied, setCopied] = useState("");
  const copy = (label: string, value: string) => {
    void navigator.clipboard
      ?.writeText(value.replace(/\s/g, ""))
      .then(() => setCopied(label))
      .catch(() => undefined);
  };
  return (
    <div className="co-testcard">
      <strong>Local test card (Square sandbox, no real money)</strong>
      <ul>
        {TEST_CARD.map(([label, value]) => (
          <li key={label}>
            <span>{label}</span>
            <code>{value}</code>
            <button type="button" className="sh-btn sh-btn--ghost" onClick={() => copy(label, value)}>
              {copied === label ? "Copied" : "Copy"}
            </button>
          </li>
        ))}
      </ul>
      <small>Square asks for a US ZIP because its test card is an American card.</small>
    </div>
  );
}

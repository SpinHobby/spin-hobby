import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { visitSource } from "../../lib/attribution";
import { MASCOTS } from "../mascots";
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { isOn } from "../../features";
import { Link, Navigate, useLocation } from "react-router-dom";
import { movedInApp } from "../../components/navigation/pageMoves";
import "../../components/styles/tokens.scss";
import "./checkout.scss";
import { countCheckoutView } from "../../lib/analytics";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import { price } from "../format";
import { announce, useLineFocus } from "../../components/hooks";
import { useAuth, useLocalState, useTheme } from "../hooks";
import { SUPPORT_EMAIL } from "../links";
import { useDocumentHead } from "../seo";
import { useStoreConfigState } from "../storeConfig";
import { BUY_NOW_PATH, lineCap, useBuyNow, useCart } from "../storefront/data";
import { adoptSharedBuyNow, takenOut } from "../storefront/savedLines";
import { PayPalPay, SquarePay, WalletCancelled, type CheckoutConfig } from "./Payments";
import { Field, FieldProblems } from "./Field";
import { fieldId, goToField, type FieldProblem } from "./fields";
import { formatPhone, formatPostal, localPhone, phoneWithCountry } from "./formatInput";
import { POSTAL_RE, PROVINCES, STATES } from "./regions";
import { regionMismatch, regionNoteId } from "./addressCheck";
import { ADDRESS_KEY, EMAIL_KEY, keepOwner, keepReminder, keptReminder, openSavedDetails } from "./savedDetails";
import { OrderConfirmation, RegionNote, UsDutiesNote } from "./CheckoutTruth";
import { confirmedWords, useOrderConfirmation } from "./orderConfirmation";
import { CartChanged, QuoteProblem } from "./QuoteProblem";
import { movedOn } from "../support/orderWords";
import { shopOptionTime } from "../shopTransit";
import { framedPhoto } from "../photo";
import { CheckoutAddOns } from "../storefront/Suggestions";
import type { Product } from "../types";
import { ShopLogo } from "../ShopLogo";
import { HolidayNotice } from "../HolidayNotice";
import { checkoutChoices, deliveryOptionName } from "../holidayDelivery";
import { DeliveryChoice, GiftFields, PickupConfirmation, PickupContact, PickupInstructions } from "./PickupAndGift";
import {
  changedReason,
  codeLosesFreeShipping,
  codeTakenOff,
  declinedBy,
  noCertainAnswer,
  optionReplaced,
  refusedForCertain,
  totalsMovedBy,
  unconfirmedBy,
} from "./quoteChanges";
import { clearPlacedOrder, rememberPlacedOrder } from "./lastOrder";
import {
  alreadyTaken,
  cartEmptied,
  chargedHere,
  holdAccount,
  holdProof,
  keepHold,
  leftChargeMoved,
  letGo,
  markAnswered,
  markChecked,
  markTaken,
  markUnanswered,
  markWaiting,
  onLeftCharge,
  onWaitsChange,
  orderPaid,
  orderUnsure,
  placedEmail,
  proofFor,
  rememberCode,
  rememberedCode,
  rememberPlacedEmail,
  sameWait,
  sentEmail,
  setAsideItems,
  stopWaiting,
  tabOrder,
  takeOver,
  waitingList,
  wasBuyNow,
  withHold,
  type Held,
  type WaitingOn,
} from "./ownHold";
import {
  CHARGE_ANSWER_LOST,
  CHECK_ENDED,
  CHECKING_HERE,
  checksItemsFirst,
  eitherWay,
  PAID_AFTER_CANCEL,
  PAID_BESIDE,
  PAY_AGAIN_RISK,
  SIGNED_OUT_EMPTY,
  SIGNED_OUT_WHILE_CHECKING,
  UNANSWERED_EMPTY,
  UNANSWERED_HERE,
  UPDATES_ITSELF,
  type PaymentNews,
  type SettledPayment,
} from "./paymentSettled";
import {
  askable,
  askAbout,
  askEvery,
  cartNews,
  checkingState,
  emptyCartWords,
  entryNews,
  leftInCart,
  noteWords,
  pendingHere,
  unansweredHere,
  waitsHere,
  type NewsAction,
} from "./unsureNews";
import { giftBody, NO_GIFT, pickupErrors, pickupOffer, recalledPickup, rememberPickup, type Delivery, type Gift } from "./pickup";

// the sign-in form, fetched only for a buyer signed out while their payment was being checked
const SignInPanel = lazy(() => import("../SignIn").then((m) => ({ default: m.SignInPanel })));

const MASCOT = MASCOTS.chibi;

interface Address {
  firstName: string;
  lastName: string;
  address1: string;
  address2: string;
  city: string;
  province: string;
  postalCode: string;
  country: "CA" | "US";
  phone: string;
}
const EMPTY_ADDRESS: Address = {
  firstName: "",
  lastName: "",
  address1: "",
  address2: "",
  city: "",
  province: "AB",
  postalCode: "",
  country: "CA",
  phone: "",
};

interface QuoteLine {
  variationId: string;
  itemId: string;
  name: string;
  imageUrl: string | null;
  unitPriceCents: number;
  quantity: number;
  isPreorder: boolean;
  lineCents: number;
}
interface Quote {
  lines: QuoteLine[];
  subtotalCents: number;
  /** What the discount code took off the goods. */
  discountCents: number;
  /** The code that applied, or null. `freeShipping`: it makes the cheapest option free and takes nothing off the goods (discountCents 0). */
  discount: { code: string; label: string; freeShipping?: boolean } | null;
  /** Why the typed code doesn't apply, or null. */
  discountMessage: string | null;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  warnings: { variationId: string; code: string; message: string }[];
  /** Rewards points this cart earns a signed-in customer (null while rewards are off; older APIs send nothing). */
  rewardPoints?: number | null;
  /** The courier options for this cart and address, cheapest first (older APIs send none). */
  shippingOptions?: ShippingOption[];
  shippingOption?: ShippingOption | null;
  /** Couriers' live rates (true) or the shop's flat standard/express prices (false). */
  shippingLive?: boolean;
  /**
   * This buyer's own earlier payment for these items or this code is still being checked (a card charge whose answer didn't come
   * back): what to tell them ("Please don't pay again yet"). Paying waits until a quote no longer says so. Older APIs send nothing.
   */
  paymentChecking?: string | null;
  /** How this buyer's own unsure payment for these items or this code ended (./paymentSettled.ts). Older APIs send nothing. */
  paymentSettled?: SettledPayment | null;
}

/** One courier choice: `cents` is what the shopper pays (free-shipping rule applied), `fullCents` what the courier charges. */
interface ShippingOption {
  id: string;
  carrier: string;
  service: string;
  cents: number;
  fullCents: number;
  days: number | null;
  free: boolean;
}

/** "Canada Post · Expedited Parcel"; the shop's own flat options are just "Standard" / "Express" (the holiday notice uses the same name). */
const optionName = deliveryOptionName;
/** "3 business days"; the flat options keep the shop's usual wording. */
const optionTime = (o: ShippingOption) =>
  o.days != null
    ? `${o.days} business day${o.days === 1 ? "" : "s"}, tracked`
    : o.id.endsWith("express")
      ? shopOptionTime("express")
      : o.carrier === "Spin Hobby"
        ? shopOptionTime("standard")
        : "Tracked";

/** The API's words for an item that is no longer in the catalog (spin-hobby-server, quote.service.ts). */
const NO_LONGER_LISTED = "An item in your cart is no longer available.";

// Fallback when the server doesn't expose /checkout/config yet. Only PayPal can work without it,
// and only if the client ID matches the server's PAYPAL_CLIENT_ID.
const ENV_PAYPAL_ID: string | undefined = import.meta.env.VITE_PAYPAL_CLIENT_ID;

/** Used only when the shop's settings can't be read and the build names a PayPal client itself. */
const ENV_PAYPAL_CONFIG: CheckoutConfig = {
  provider: "paypal",
  paypalClientId: ENV_PAYPAL_ID ?? null,
  paypalEnv: "sandbox",
  squareApplicationId: null,
  squareLocationId: null,
  squareEnv: "sandbox",
  shippingStandardCents: 899,
  shippingExpressCents: 1999,
  freeShippingThresholdCents: 7500,
};

function addressErrors(a: Address) {
  const e: Partial<Record<keyof Address, string>> = {};
  if (!a.firstName.trim()) e.firstName = "Required";
  if (!a.lastName.trim()) e.lastName = "Required";
  if (!a.address1.trim()) e.address1 = "Required";
  if (!a.city.trim()) e.city = "Required";
  if (!a.province) e.province = "Required"; // a US address starts with no state chosen
  if (!POSTAL_RE[a.country].test(a.postalCode.trim())) e.postalCode = a.country === "CA" ? "Use A1A 1A1" : "Use 12345";
  // tax follows the address, so the server refuses a postal code that isn't in the province chosen; say so here first
  else if (regionMismatch(a)) e.postalCode = regionMismatch(a)?.field; // RegionNote, under the fields, says why
  return e;
}

/** The address fields that can be wrong, in page order (the phone, wrong only for a pickup, stands beside the email). */
const CHECKED_FIELDS: [keyof Address, string][] = [
  ["phone", "Phone"],
  ["firstName", "First name"],
  ["lastName", "Last name"],
  ["address1", "Address"],
  ["city", "City"],
  ["province", "Province"],
  ["postalCode", "Postal code"],
];
const US_NAMES: Partial<Record<keyof Address, string>> = { province: "State", postalCode: "ZIP code" };

/** The wrong fields of one address, named as on the page; a billing one says so, since both addresses may be listed together. */
function addressProblems(
  errors: Partial<Record<keyof Address, string>>,
  part: "shipping" | "billing",
  country: Address["country"],
): FieldProblem[] {
  return CHECKED_FIELDS.filter(([k]) => errors[k]).map(([k, name]) => {
    const label = (country === "US" && US_NAMES[k]) || name;
    return { id: fieldId(part, k), label: part === "billing" ? `${label} (billing address)` : label };
  });
}

/** How often a cart whose totals could not be loaded (the shop out of reach, a server error) is priced again by itself. */
const RETRY_TOTALS_MS = 10_000;

/** The checkout one press on Pay made: its order with its own proof, the email sent with it, and what it holds. */
interface MadeCheckout {
  order: number;
  email: string;
  holdToken?: string;
  held: Held;
  items: { variationId: string; quantity: number }[];
}

/** Paying stopped at the last look at the totals: an earlier payment of this tab for these items had gone through. */
class AlreadyPaid extends Error {
  constructor(readonly payment: SettledPayment) {
    super("Your earlier payment went through.");
  }
}

/** Paying stopped because a payment for these items may still go through: refused() then waits for the shop's word on it. */
const unconfirmed = (words: string) => Object.assign(new Error(words), { payload: { code: "PAYMENT_UNCONFIRMED" } });

export default function Checkout() {
  useTheme();
  const location = useLocation();
  // a reload of the success page shows only that order: nothing is asked there, since news taken there could not be said (an
  // unpaid one's sentence waits for the next visit to checkout)
  const returning = location.pathname.startsWith("/checkout/success")
    ? Number(new URLSearchParams(window.location.search).get("order"))
    : 0;
  const auth = useAuth();
  // what this tab kept about its checkout belongs to whoever is signed in now: someone else's is forgotten before anything is sent
  const account = auth.email?.toLowerCase() ?? "";
  holdAccount(account);
  // the account an answer was asked for: one that comes back after the account changed is asked again (sameAccount below)
  const accountRef = useRef(account);
  accountRef.current = account;
  // "Buy now" (/checkout/now) checks out its one item instead of the cart, and the cart is left as it is.
  const buyingNow = location.pathname.startsWith(BUY_NOW_PATH);
  if (buyingNow) adoptSharedBuyNow();
  const fullCart = useCart();
  const single = useBuyNow();
  const cart = buyingNow ? single : fullCart;
  // the lists as they are now, for a payment that answers after they changed
  const lists = useRef({ single, fullCart });
  lists.current = { single, fullCart };
  // one anonymous "checkout opened" per tab session for the same cart (src/lib/analytics.ts); "now:"/"cart:" keeps
  // a buy-now checkout from being mistaken for a cart checkout that happens to hold the same item and quantity
  const hasItems = cart.lines.length > 0;
  const cartKey = `${buyingNow ? "now" : "cart"}:${cart.lines.map((l) => `${l.variationId}:${l.quantity}`).join(",")}`;
  useEffect(() => {
    if (hasItems) countCheckoutView(cartKey);
  }, [hasItems, cartKey]);
  // whose the email and address below are: an account, "" for a guest, null when an earlier version didn't note it (./savedDetails.ts)
  const [detailsOwner, setDetailsOwner] = useState(() => openSavedDetails(account));
  const [email, setEmail] = useLocalState(EMAIL_KEY, "");
  const [ship, setShip] = useLocalState<Address>(ADDRESS_KEY, EMPTY_ADDRESS);
  // the courier option the shopper chose themselves (an id from the quote's shippingOptions); null: each quote prices the cheapest one
  const [picked, setPicked] = useState<string | null>(null);
  const pickedName = useRef("");
  // the option they chose and a fresh quote no longer offered: said until they choose again
  const [lostOption, setLostOption] = useState<{ id: string; name: string } | null>(null);
  const [billingSame, setBillingSame] = useState(true);
  /** Apple Pay, Google Pay or Afterpay, when Square offers them to this shopper. */
  const [squareExtras, setSquareExtras] = useState<string[]>([]);
  const [bill, setBill] = useState<Address>(EMPTY_ADDRESS);
  const [touched, setTouched] = useState(false); // a payment was tried: the keyboard is kept somewhere sensible
  // the boxes the last press of Pay stopped at, each until it is corrected: what the summary by the Pay button lists
  const [stoppedAt, setStoppedAt] = useState<string[]>([]);
  const [blurred, setBlurred] = useState<Set<string>>(new Set()); // boxes (by id) the shopper left, or a press of Pay stopped at: show their problems
  // someone signed in while the page is open: what a guest typed is theirs, what another account left is forgotten before it is shown
  // (signed out, the details stay as they are: the session may have ended by itself in the middle of checkout)
  // (the address the cart reminder was saved for goes with them)
  const remindedFor = useRef(keptReminder());
  if (account && detailsOwner !== null && detailsOwner !== account) {
    if (detailsOwner) {
      remindedFor.current = "";
      setEmail("");
      setShip(EMPTY_ADDRESS);
      setBill(EMPTY_ADDRESS);
      setBillingSame(true);
      setBlurred(new Set());
    }
    setDetailsOwner(account);
  }
  useEffect(() => {
    if (detailsOwner !== null) keepOwner(detailsOwner);
  }, [detailsOwner, email, ship]);
  const leave = (...ids: string[]) => setBlurred((b) => (ids.every((id) => b.has(id)) ? b : new Set([...b, ...ids])));
  const [payError, setPayError] = useState("");
  // late: the payment check recorded an earlier payment of this tab; left: the other lines still in the cart, still being checked
  // (another payment of the tab holds them) or not paid yet
  const [done, setDone] = useState<{
    orderId: number;
    status: string;
    /** The email sent with that order, or null when the page no longer knows it (the form's is then used). */
    email: string | null;
    late?: boolean;
    left?: { checking: number; unpaid: number };
    /** It went through only after it had been cancelled (./paymentSettled.ts checksItemsFirst): no packing is promised. */
    checkingItems?: boolean;
  } | null>(null);
  useDocumentHead({
    title: done || returning ? "Order confirmed | Spin Hobby" : "Checkout | Spin Hobby",
    description: "Checkout",
    path: location.pathname,
    noindex: true,
  });
  // the payments this browser waits on live in its storage (./ownHold.ts): a change to them, here or in another tab, draws the page again
  const [, redraw] = useState(0);
  // signed out while a payment was checked: the sign-in form, opened from the message that says so
  const [signInOpen, setSignInOpen] = useState(false);
  // a payment with no certain answer (504 PAYMENT_UNCONFIRMED, the connection dropped): the words for it, the one message shown until
  // the server's quote says how it ended
  const [unsure, setUnsure] = useState("");
  // the order whose charge this page is waiting for: asked about and spoken of only once that charge has ended without an answer
  const [charging, setCharging] = useState<number | null>(null);
  // a quote answered before a charge ended may speak of that very charge: only later ones say how earlier payments stand
  const chargeEndedAt = useRef(0);
  const quoteAskedAt = useRef(0);
  // the buyer has left this page (Back): a charge it asked for goes on, but its answer is for the checkout page open by then
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  // said once when the earlier payment's check ended without it going through (./paymentSettled.ts)
  const [settledNote, setSettledNote] = useState("");
  // an order whose earlier payment, for nothing on this page, went through: said beside what the buyer is doing here (PAID_BESIDE)
  const [paidBeside, setPaidBeside] = useState<number | null>(null);
  // payments another tab stopped waiting on: asked about once more, so this page says how they ended too
  const [endedElsewhere, setEndedElsewhere] = useState<WaitingOn[]>([]);
  // as they are now, for a payment window approved after they changed
  const endedNow = useRef(endedElsewhere);
  endedNow.current = endedElsewhere;
  const reasonId = useId();
  const payHeadingRef = useRef<HTMLHeadingElement>(null);
  const payErrorRef = useRef<HTMLDivElement>(null);
  const payControlsRef = useRef<HTMLDivElement>(null);
  const signInButtonRef = useRef<HTMLButtonElement>(null);
  const signInFormRef = useRef<HTMLDivElement>(null);
  /** The checkout behind each PayPal window opened here, by PayPal's own order id. */
  const paypalMade = useRef(new Map<string, MadeCheckout>());
  // from the press on Pay until that payment has answered: news of an earlier payment waits, so it never replaces the page of a
  // payment under way
  const [paying, setPaying] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false); // phones: the order summary folds away above the form
  const [codeInput, setCodeInput] = useState("");
  // sent with every quote while it applies, and kept for the tab across a reload (./ownHold.ts; the server still decides)
  const [appliedCode, setAppliedCode] = useState(rememberedCode);
  useEffect(() => rememberCode(appliedCode), [appliedCode]);
  const [codeMessage, setCodeMessage] = useState("");
  // a code that applied and was then taken off raises the total: said by the Pay button too, since phones fold the summary away (one
  // refused as it is typed in the summary is answered there)
  const codeApplied = useRef(!!appliedCode);
  const [codeOff, setCodeOff] = useState<{ code: string; why: string } | null>(null);
  // the code refused while pickup was chosen: pickup may be the only reason, so it is asked for again once they choose shipping
  // (`code` is empty once they typed in the box: that one is no longer wanted, though what was said of it still goes)
  const refusedForPickup = useRef<{ code: string } | null>(null);
  // ship or pick up in Calgary, and the gift note (PickupAndGift.tsx; behind the localPickup flag)
  const [delivery, setDelivery] = useState<Delivery>("ship");
  const [gift, setGift] = useState<Gift>(NO_GIFT);

  useEffect(() => {
    if (!email && auth.email) setEmail(auth.email);
  }, [auth.email, email, setEmail]);

  // A signed-in customer gets their saved address filled in (saved at the welcome step or by "Save for next time" below), or at
  // least their own name and phone when no address is saved yet. Only into an empty form: never over what they typed.
  const shipEmpty = !ship.address1.trim() && !ship.firstName.trim();
  useEffect(() => {
    if (!auth.email || !shipEmpty) return;
    let live = true;
    api<{
      address: (Omit<Address, "address2" | "phone"> & { address2: string | null; phone: string | null }) | null;
      profile?: { firstName: string | null; lastName: string | null; phone: string | null };
    }>("/account/address")
      .then(({ address, profile }) => {
        if (!live) return;
        setShip((s) => ({
          ...s,
          ...(address ? { ...address, address2: address.address2 ?? "" } : {}),
          firstName: address?.firstName || profile?.firstName || s.firstName,
          lastName: address?.lastName || profile?.lastName || s.lastName,
          phone: localPhone(address?.phone || profile?.phone || s.phone),
        }));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [auth.email, shipEmpty, setShip]);

  // A cart reminder email's link (/checkout?restore=<token>): put that cart back, then drop the token from the address.
  const restoreToken = new URLSearchParams(location.search).get("restore");
  const [restoring, setRestoring] = useState(!!restoreToken);
  // the cart was emptied here: this tab has no unfinished checkout of its own to send back any more, unless its payment is still
  // being checked: the proof then stays, so a new checkout can't charge again (./ownHold.ts). Emptied from another tab while this one
  // is paying, it waits until that payment has answered.
  const hadItems = useRef(false);
  useEffect(() => {
    if (hasItems) hadItems.current = true;
    else if (hadItems.current && !restoring && !paying) {
      hadItems.current = false;
      // the code goes from the page either way: a payment still checked keeps its own code in what the tab waits on, and a new,
      // unrelated cart must not be tied to that payment by it
      cartEmptied();
      setAppliedCode("");
      setCodeOff(null);
      setLostOption(null);
      refusedForPickup.current = null;
    }
  }, [hasItems, restoring, paying]);
  const { add: addToCart, qtyOf: cartQtyOf, setQty: setCartQty } = fullCart;
  useEffect(() => {
    if (!restoreToken) return;
    let live = true;
    api<{ items: { product: Product; quantity: number }[] }>(`/checkout/cart-reminder/${encodeURIComponent(restoreToken)}`)
      .then((r) => {
        if (!live) return;
        for (const { product, quantity } of r.items) {
          const have = cartQtyOf(product.variationId);
          if (!have) addToCart(product, quantity);
          else if (have < quantity) setCartQty(product.variationId, quantity);
        }
      })
      .catch(() => undefined) // expired or stopped: the cart stays as it is
      .finally(() => {
        if (!live) return;
        setRestoring(false);
        window.history.replaceState(null, "", location.pathname);
      });
    return () => {
      live = false;
    };
    // once per link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoreToken]);

  // "Email me my cart if I don't finish": never ticked for the shopper. While ticked, the cart is saved for one reminder.
  const [remind, setRemind] = useLocalState("spinhobby-cart-reminder", false);
  // signed in: after a paid order, the name, phone and address become the account's saved address (ticked unless they untick it)
  const [saveForNext, setSaveForNext] = useLocalState("spinhobby-checkout-save", true);
  const buyerEmail = email.trim().toLowerCase();
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail);
  const remindLines = useMemo(() => cart.lines.map((l) => ({ variationId: l.variationId, quantity: l.quantity })), [cart.lines]);
  const remindSent = useRef<string>("");
  // one request at a time, so a late one can't put back what a later one removed
  const reminding = useRef(Promise.resolve());
  const [typingEmail, setTypingEmail] = useState(false);
  useEffect(() => {
    // an address still being typed is nobody's yet (the box may also have left the page with the keyboard in it)
    if (typingEmail && document.activeElement?.id === fieldId("contact", "email")) return;
    const lines = remind ? remindLines : [];
    const key = `${buyerEmail}|${JSON.stringify(lines)}`;
    const save = async (to: string, what: typeof remindLines) => {
      const before = remindedFor.current;
      const note = (saved: string) => keepReminder((remindedFor.current = saved));
      if (what.length) note(to); // also when its answer is lost
      try {
        await api("/checkout/cart-reminder", { method: "POST", body: JSON.stringify({ email: to, lines: what }) });
        if (!what.length) note("");
      } catch (e) {
        if (refusedForCertain(e)) note(before);
      }
    };
    /** Saved for an address the shopper has corrected since: that one is removed. */
    const stale = () => !!remindedFor.current && remindedFor.current !== buyerEmail;
    const wanted = emailOk && (remind || remindedFor.current === buyerEmail);
    // nothing to tell the server: unticked and never saved, or the same as last time
    if (!stale() && (!wanted || remindSent.current === key)) return;
    const timer = window.setTimeout(() => {
      reminding.current = reminding.current.then(async () => {
        if (stale()) await save(remindedFor.current, []);
        // (not removed: tried again at the next change, and no second one is saved beside it)
        if (stale() || !wanted) return;
        remindSent.current = key;
        await save(buyerEmail, lines);
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [remind, emailOk, buyerEmail, remindLines, typingEmail]);

  // The shop's payment settings, shared with the rest of the site (src/v3/storeConfig.ts): null when they can't be read.
  const settings = useStoreConfigState();
  const config: CheckoutConfig | null = settings ?? (settings === null && ENV_PAYPAL_ID ? ENV_PAYPAL_CONFIG : null);
  const configError = settings === null && !ENV_PAYPAL_ID ? "Online payment isn't available right now." : "";
  // pickup: offered by the server and the flag, chosen, and no pre-order in the cart (those ship on release)
  const offer = pickupOffer(settings);
  const hasPreorder = cart.lines.some((l) => l.isPreorder);
  const pickup = !!offer && delivery === "pickup" && !hasPreorder;

  // until a US state is chosen the cart is priced for a real one (the API takes no empty one), so its totals show; paying waits for
  // the choice
  const quotedProvince = ship.province || "WA";
  // the postal code goes with the quote once it looks complete: couriers price to it
  const postalReady = POSTAL_RE[ship.country].test(ship.postalCode.trim());
  // a code may be for one use per customer, so whose it is goes with it (never without one: typing an email then prices nothing again)
  const codeEmail = appliedCode && emailOk ? buyerEmail : "";
  const quoteInput = useMemo(
    () => ({
      items: cart.lines.map((l) => ({ variationId: l.variationId, quantity: l.quantity })),
      shippingMethod: "standard" as const,
      country: ship.country,
      province: quotedProvince,
      ...(postalReady && !pickup ? { postalCode: ship.postalCode.trim(), city: ship.city.trim() } : {}),
      ...(picked && !pickup ? { shippingOption: picked } : {}),
      ...(appliedCode ? { discountCode: appliedCode } : {}),
      ...(codeEmail ? { email: codeEmail } : {}),
      ...(pickup ? { delivery: "pickup" as const } : {}),
    }),
    [cart.lines, ship.country, quotedProvince, postalReady, ship.postalCode, ship.city, picked, appliedCode, codeEmail, pickup],
  );

  // The priced cart (GET-like: nothing is saved by asking). A short pause after each change, so typing a postal code
  // doesn't ask per key; totals priced before (the other courier picked again, coming back to this page) show at once
  // and are still asked for again, because stock and prices move. Paying waits for that fresh answer (`quoting`).
  const quoteKey = JSON.stringify(quoteInput);
  const [pausedKey, setPausedKey] = useState(quoteKey);
  useEffect(() => {
    const timer = window.setTimeout(() => setPausedKey(quoteKey), 250);
    return () => window.clearTimeout(timer);
  }, [quoteKey]);
  const client = useQueryClient();
  const askedKey = client.getQueryData(["cart", "quote", quoteKey]) !== undefined ? quoteKey : pausedKey;
  const hasLines = cart.lines.length > 0;
  /** An answer asked while one account was signed in and come back for another is asked again, so nobody gets another's news. */
  const sameAccount = async <T,>(ask: () => Promise<T>): Promise<T> => {
    for (let i = 0; ; i++) {
      const by = accountRef.current;
      const answer = await ask();
      if (accountRef.current === by || i >= 2) return answer;
    }
  };
  // while the page says a payment is being checked, for any reason, it asks again by itself, also after a request failed
  const asksAgain = useRef<number | false>(false);
  const priced = useQuery({
    queryKey: ["cart", "quote", askedKey],
    enabled: hasLines && !done && !returning,
    // with the proof of the buyer's own unfinished checkout, which then doesn't hold its items against them (./ownHold.ts)
    queryFn: () => {
      quoteAskedAt.current = Date.now();
      const ids = (JSON.parse(askedKey) as typeof quoteInput).items.map((i) => i.variationId);
      return sameAccount(() => api<Quote & { success: true }>("/cart/quote", { method: "POST", body: withHold(askedKey, proofFor(ids)) }));
    },
    staleTime: 0,
    placeholderData: keepPreviousData, // the last totals stay on screen while new ones are worked out
    // coming back from a payment window must not hold up the payment that is under way
    refetchOnWindowFocus: false,
    // totals that could not be loaded are asked for again soon; while an earlier payment is being checked they are asked for again now
    // and then, so paying opens once it is settled
    refetchInterval: (q) =>
      noCertainAnswer(q.state.error) ? RETRY_TOTALS_MS : asksAgain.current || (q.state.data?.paymentChecking ? 30_000 : false),
  });
  // Every payment still waited on, whichever tab asked for it, is asked about with a quote of its own items, again and again,
  // whatever the cart holds now (./unsureNews.ts): a second unsure payment, or one hidden behind a later one, is never lost.
  const waitList = waitingList().filter((w) => charging === null || w.order !== charging);
  const toAsk = askable([...waitList, ...endedElsewhere]);
  const askedAbout = useQuery({
    queryKey: ["cart", "waited", JSON.stringify(toAsk)],
    enabled: toAsk.length > 0 && !done && !returning,
    queryFn: () =>
      Promise.all(
        toAsk.map(
          (on) =>
            sameAccount(() =>
              api<PaymentNews>("/cart/quote", {
                method: "POST",
                body: withHold(askAbout(on, { country: ship.country, province: quotedProvince }), on.holdToken),
              }),
            )
              .then((fresh) => ({ on, fresh }))
              .catch(() => null), // asked again in 30 seconds
        ),
      ),
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: () => askEvery(toAsk),
  });
  const quote: Quote | null = hasLines ? (priced.data ?? null) : null;
  // why the last try failed, kept through the next one, so the message and its button don't come and go
  const quoteFailure = useRef("");
  if (priced.isError) quoteFailure.current = errorMessage(priced.error) ?? "";
  else if (priced.isSuccess) quoteFailure.current = "";
  const quoteError = hasLines && !quote ? quoteFailure.current : "";
  const quoting = hasLines && !done && (askedKey !== quoteKey || priced.isFetching);
  // what a fresh quote says about the choices sent with it
  const answer = priced.isPlaceholderData ? undefined : priced.data;
  useEffect(() => {
    // (an answer about choices that changed since says nothing of the new ones: a code refused for the email typed before)
    if (!answer || askedKey !== quoteKey) return;
    // the option they chose isn't offered any more: the quote priced the cheapest one, as when none is chosen, and the page says so
    if (picked && answer.shippingOption && answer.shippingOption.id !== picked) {
      setLostOption({ id: picked, name: pickedName.current });
      setPicked(null);
    }
    // a code that doesn't (or no longer) applies is dropped with its reason, so it never blocks paying
    if (answer.discountMessage) {
      setCodeMessage(answer.discountMessage);
      setAppliedCode("");
      if (pickup) refusedForPickup.current = { code: appliedCode };
      if (codeApplied.current) setCodeOff({ code: appliedCode, why: answer.discountMessage });
      codeApplied.current = false;
    } else if (answer.discount) {
      setCodeMessage("");
      codeApplied.current = true;
    }
  }, [answer, askedKey, quoteKey, appliedCode, pickup, picked]);
  // from pickup back to shipping: what was said of the code no longer holds, so it is asked for again (the server still decides)
  useEffect(() => {
    const refused = refusedForPickup.current;
    if (pickup || !refused) return;
    refusedForPickup.current = null;
    setCodeMessage("");
    setCodeOff(null);
    if (refused.code) setAppliedCode(refused.code);
  }, [pickup]);

  const shipErrors: Partial<Record<keyof Address, string>> = pickup ? pickupErrors(ship) : addressErrors(ship);
  const billErrors: Partial<Record<keyof Address, string>> = billingSame || pickup ? {} : addressErrors(bill);
  const formValid = emailOk && !Object.keys(shipErrors).length && !Object.keys(billErrors).length;
  // every field that holds up paying, in page order
  const problems: FieldProblem[] = [
    ...(emailOk ? [] : [{ id: fieldId("contact", "email"), label: "Email" }]),
    ...addressProblems(shipErrors, "shipping", ship.country),
    ...addressProblems(billErrors, "billing", bill.country),
  ];
  // The summary answers one press: a box is taken off once it is right, and a problem that comes later (another billing address opened,
  // a postal code being retyped) waits for the next press, so the alert never speaks up while the shopper is filling in the form.
  const problemIds = problems.map((p) => p.id).join(" ");
  useEffect(() => {
    const wrong = problemIds.split(" ");
    setStoppedAt((ids) => (ids.every((id) => wrong.includes(id)) ? ids : ids.filter((id) => wrong.includes(id))));
  }, [problemIds]);
  const listed = problems.filter((p) => stoppedAt.includes(p.id));
  // the buyer's own earlier payment is still being checked (the server's quote says so, or a payment just ended without a certain
  // answer): paying waits, and one message says why
  // (also while a payment waited on holds an item of this cart, or the buyer was signed out while one was checked: ./unsureNews.ts)
  const cartIds = cart.lines.map((l) => l.variationId);
  const said = charging === null && priced.dataUpdatedAt >= chargeEndedAt.current ? quote : null;
  const setAside = setAsideItems();
  const state = checkingState(said, unsure, waitList, cartIds, setAside);
  const { checking, signedOut: signedOutHere } = state;
  asksAgain.current = state.asksAgain;
  // the server's words once its quote says so: they replace what the payment's own answer said
  const checkingText = signedOutHere
    ? SIGNED_OUT_WHILE_CHECKING
    : said?.paymentChecking || unsure || (unansweredHere(waitList, cartIds) ? UNANSWERED_HERE : CHECKING_HERE);
  const quoteOk = !!quote && quote.lines.length > 0 && quote.warnings.length === 0 && !checking;
  const canPay = formValid && quoteOk && !quoting;
  // only the fresh totals are waited for: the Pay button says so itself, since a press on it does nothing until they are in
  const repricing = quoteOk && quoting && !paying && charging === null;
  // Payment is on the page from the start; this says what still stands between the shopper and it.
  const missing = [
    !emailOk && "your email",
    Object.keys(shipErrors).length > 0 && (pickup ? "your name and phone" : "your shipping address"),
    Object.keys(billErrors).length > 0 && "your billing address",
  ].filter((m): m is string => Boolean(m));
  const missingText = missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}` : missing[0];
  // while a payment is being checked its own message says why (and the 30-second re-asks don't flash "Updating totals…")
  const hint = checking
    ? ""
    : quoting && !quoteError
      ? "Updating totals…"
      : missing.length
        ? `Fill in ${missingText} to pay.`
        : !quote && !quoteError
          ? "Working out your totals…"
          : "";

  // the cart changed or couldn't be priced, or its code was taken off: said above the Pay button too (./QuoteProblem.tsx), since phones fold the summary away.
  // Not while a payment is being checked (its own message is the one thing said there), nor while this page's own charge is
  // running (totals asked for meanwhile already count the item as bought).
  // What the buyer's own unsure payment holds may count as sold only because of that payment: it is never called so, nor taken out by
  // "Update my cart" (removing it stays their choice).
  const ownHeld = (id: string) => !!setAside?.includes(id) || pendingHere(waitingList(), [id]);
  // an item that left the catalog has no name there any more: the cart still knows it
  const named = (w: Quote["warnings"][number]) => {
    const name = w.message === NO_LONGER_LISTED && cart.lines.find((l) => l.variationId === w.variationId)?.name;
    return name ? { ...w, message: `${name} is no longer available.` } : w;
  };
  const warnings = (quote?.warnings ?? []).filter((w) => !ownHeld(w.variationId)).map(named);
  const optionGone =
    lostOption && quote?.shippingOption && !pickup
      ? optionReplaced(lostOption.name, optionName(quote.shippingOption), !!quote.shippingOptions?.some((o) => o.id === lostOption.id))
      : "";
  const quoteProblem = !checking && !paying && charging === null && (warnings.length > 0 || !!quoteError || !!codeOff || !!optionGone);

  // what a pay button that is off is described by: the payment being checked, or what is still missing and what is wrong with the cart
  const payReason = checking
    ? `${reasonId}-checking`
    : [!canPay && hint && `${reasonId}-hint`, quoteProblem && `${reasonId}-quote`].filter(Boolean).join(" ") || undefined;

  /**
   * Paying with details missing: FieldProblems, by the Pay button, says which ones (the one alert of the press, so no payError beside
   * it), and once the fields show their errors the first of them is brought into view with the keyboard in it (screen readers then
   * read its label, "invalid" and the error).
   */
  const stopForDetails = () => {
    const first = problems[0];
    if (!first) return setPayError("Complete your details first.");
    const ids = problems.map((p) => p.id);
    setStoppedAt(ids);
    leave(...ids);
    window.setTimeout(() => goToField(first.id), 0);
  };

  /** "Update my cart", by the Pay button or in the summary: the cart takes the quote's quantities. */
  const updateCart = () => {
    if (!quote) return;
    setPayError(""); // "Update your cart to continue" from a stopped payment is done now
    const q = new Map(quote.lines.map((l) => [l.variationId, l.quantity]));
    for (const l of cart.lines) if (!ownHeld(l.variationId)) cart.setQty(l.variationId, q.get(l.variationId) ?? 0);
  };
  // The shopper's own changes to the lines in the summary: the keyboard stays in the list when a line goes, and what changed is said once,
  // with the new total, after the last of several quick presses. Changes from elsewhere (another tab, "Update my cart") say nothing.
  const emptyHeadingRef = useRef<HTMLHeadingElement>(null);
  const takingOut = useLineFocus(".co-line", cartIds, () => emptyHeadingRef.current);
  const changedLines = useRef(new Map<string, string>()); // names by variation id
  const changeQty = (l: { variationId: string; name: string }, quantity: number) => {
    // (without its one item a "Buy now" checkout gives way to the cart's, a page change that is announced as one)
    if (quantity > 0 || !buyingNow) changedLines.current.set(l.variationId, l.name);
    if (quantity <= 0 && !buyingNow) takingOut(l.variationId);
    cart.setQty(l.variationId, quantity);
  };
  useEffect(() => {
    if (quoting || done || !changedLines.current.size) return;
    const said = [...changedLines.current].map(([id, name]) => {
      const line = cart.lines.find((l) => l.variationId === id);
      return line ? `Quantity of ${name}: ${line.quantity}.` : `${name} removed.`;
    });
    changedLines.current.clear();
    if (quote?.lines.length) said.push(`Total ${price(quote.totalCents)}.`);
    announce(said.join(" "));
  }, [quoting, done, cart.lines, quote]);

  // The buttons above Pay go away once they have worked: the keyboard moves to the Payment heading instead of being lost.
  const updateByPay = () => {
    updateCart();
    payHeadingRef.current?.focus({ preventScroll: true });
  };
  const retryQuote = () => {
    void priced.refetch();
    payHeadingRef.current?.focus({ preventScroll: true });
  };

  const toServerAddress = (a: Address) => ({
    firstName: a.firstName.trim(),
    lastName: a.lastName.trim(),
    address1: a.address1.trim(),
    address2: a.address2.trim() || undefined,
    city: a.city.trim(),
    province: a.province,
    postalCode: a.postalCode.trim().toUpperCase(),
    country: a.country,
    phone: phoneWithCountry(a.phone),
  });

  /** Who pays, for the bank's check of the card: the billing details the order is saved with (createIntent). */
  const billingContact = () => {
    const payer = toServerAddress(billingSame || pickup ? ship : bill);
    const phone = pickup && payer.phone;
    return {
      givenName: payer.firstName,
      familyName: payer.lastName,
      email: email.trim(),
      ...(phone ? { phone } : {}),
      ...(pickup
        ? {}
        : {
            countryCode: payer.country,
            state: payer.province,
            city: payer.city,
            postalCode: payer.postalCode,
            addressLines: [payer.address1, payer.address2].filter((line): line is string => !!line),
          }),
    };
  };

  /**
   * The server's quote replaces the totals on screen. A code it no longer accepts is dropped with its reason, as when a fresh quote
   * says so (the next quote is then asked without it, the way the server priced this one).
   */
  const takeServerQuote = (fresh: Quote) => {
    client.setQueryData(["cart", "quote", quoteKey], { ...fresh, success: true });
    if (appliedCode && !fresh.discount) {
      setAppliedCode("");
      if (pickup) refusedForPickup.current = { code: appliedCode };
      setCodeMessage(fresh.discountMessage ?? "That code is no longer available.");
    }
    // the sentence of the stopped payment says so already
    if (picked && !fresh.paymentChecking && fresh.shippingOption && fresh.shippingOption.id !== picked) setPicked(null);
  };

  /** What a checkout of this cart holds. */
  const heldNow = (): Held => ({ variationIds: cartIds, code: appliedCode || null, ...(buyingNow ? { buyNow: true as const } : {}) });

  /** Makes the order for a press on Pay. Nothing is asked of the card or PayPal account here. */
  const createIntent = useCallback(async () => {
    setPayError("");
    setTouched(true);
    // their earlier payment is still being checked: never a second one (the server refuses it too)
    if (checking) throw unconfirmed(checkingText);
    if (!canPay) throw new Error("Complete your details first.");
    // the option on screen goes with the order, whoever chose it: one the totals didn't show is never charged unseen
    const shown = pickup ? undefined : quote?.shippingOption?.id;
    const asked = shown ? { ...quoteInput, shippingOption: shown } : quoteInput;
    clearPlacedOrder(); // a new payment: until it is placed, a page that breaks says the cart is saved, not that an order went through
    // The totals once more, just before the order is made: a price, a code or stock that moved since the page priced the cart is
    // shown and explained, never charged unseen. The fresh answer replaces the one on screen.
    const fresh = await client.fetchQuery({
      queryKey: ["cart", "quote", quoteKey],
      queryFn: () => api<Quote & { success: true }>("/cart/quote", { method: "POST", body: withHold(quoteKey) }),
      staleTime: 0,
    });
    if (fresh.paymentChecking) {
      takeServerQuote(fresh);
      throw unconfirmed(fresh.paymentChecking);
    }
    // or it went through after this page last asked: its confirmation, never a second charge
    const paid = cartNews(fresh, { list: waitingList(), order: tabOrder(), unsure: "", about: heldNow() })?.paid;
    if (paid) throw new AlreadyPaid(paid);
    const moved = changedReason(asked, quote, fresh, price);
    if (moved) {
      takeServerQuote(fresh);
      throw new Error(moved);
    }
    if (gone.current) throw new Error("Checkout was left before paying.");
    // or another tab has just asked for the payment of one of these items
    if (pendingHere(waitingList(), cartIds)) throw unconfirmed(CHECKING_HERE);
    // or an item left the cart since Pay was pressed: another tab may just have paid for it
    const { lines } = buyingNow ? lists.current.single : lists.current.fullCart;
    if (quoteInput.items.some((i) => !lines.some((l) => l.variationId === i.variationId)))
      throw new Error("Your cart changed. Check the new total, then pay again.");
    // a pickup order sends who collects it, never an address
    const contact = { firstName: ship.firstName.trim(), lastName: ship.lastName.trim(), phone: phoneWithCountry(ship.phone) };
    const sent = email.trim();
    const res = await api<{
      orderId: number;
      provider: "paypal" | "square" | "test";
      paypalOrderId?: string;
      amountCents?: number;
      holdToken?: string;
    }>("/checkout/intent", {
      method: "POST",
      // the proof lets the server cancel this tab's own earlier unpaid checkout instead of counting it against this one
      body: withHold({
        quote: asked,
        email: sent,
        shipping: pickup ? contact : toServerAddress(ship),
        billing: pickup ? contact : toServerAddress(billingSame ? ship : bill),
        ...giftBody(gift),
        source: visitSource(), // where the visit came from, for the owner's report (none if the browser asks not to be tracked)
      }),
    }).catch((e: unknown) => {
      // 409 CART_CHANGED carries the server's own quote (a single-use code another checkout holds, stock, the courier option):
      // the summary shows it and says what changed, so paying again pays that total instead of meeting the same refusal
      const payload = (e as { payload?: { code?: string; quote?: Quote } }).payload;
      if (payload?.code !== "CART_CHANGED" || !payload.quote) throw e;
      takeServerQuote(payload.quote);
      throw new Error(changedReason(asked, quote, payload.quote, price) ?? "Your cart changed. Check the new total, then pay again.");
    });
    const made: MadeCheckout = {
      order: res.orderId,
      email: sent,
      holdToken: res.holdToken,
      held: heldNow(),
      items: quoteInput.items,
    };
    keepHold(res.holdToken, res.orderId, { ...made.held, email: sent }); // this checkout is now the tab's own unfinished one, until it is paid
    if (gone.current) throw new Error("Checkout was left before paying.");
    return { made, paypalOrderId: res.paypalOrderId };
    // takeServerQuote and heldNow are made again each render from the values listed here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canPay, checking, checkingText, quoteInput, quoteKey, quote, email, ship, bill, billingSame, pickup, gift, client, appliedCode]);

  /**
   * The order is paid: after the payment's own answer, or (`late`) once the server said so of an earlier payment whose answer never
   * came back. Only what the order bought leaves the list it was bought from (the cart, or the "Buy now" item): the list may have
   * changed while the payment was under way. `askedIds`: the items late news was asked about; `sentTo`: the email sent with that order,
   * when it is no longer waited on. Another tab's payment for nothing on this page never replaces what the buyer is doing here.
   */
  const finish = (
    paid: Omit<SettledPayment, "paid">,
    { late = false, buyNow, askedIds = [], sentTo }: { late?: boolean; buyNow?: boolean; askedIds?: string[]; sentTo?: string },
  ) => {
    const { orderId, status } = paid;
    // A late one says nothing the page doesn't know about that order: the form may have changed while it waited (pickup chosen, the
    // address edited), so no address is saved from it and the confirmation asks the server whether it ships or is picked up.
    // Nor is one that may be someone else's saved to this account (kept by an earlier version under another email, or the account
    // changed while the payment was under way).
    const theirs = detailsOwner === account && accountRef.current === account;
    if (!late && detailsOwner === null) setDetailsOwner(account); // an order was placed with them
    if (!late && auth.email && saveForNext && !pickup && theirs) {
      const a = toServerAddress(ship);
      // best effort: the order is placed either way
      void api("/account/address", {
        method: "PUT",
        body: JSON.stringify({
          firstName: a.firstName,
          lastName: a.lastName,
          phone: a.phone ?? null,
          address: {
            address1: a.address1,
            address2: a.address2,
            city: a.city,
            province: a.province,
            postalCode: a.postalCode,
            country: a.country,
          },
        }),
      }).catch(() => undefined);
    }
    const orderIds = [...paid.items.map((i) => i.variationId), ...askedIds];
    const boughtNow = buyNow ?? wasBuyNow(orderId, orderIds);
    const now = lists.current;
    const from = boughtNow ? now.single : now.fullCart;
    // every tab that waits on the order hears of it, some before its own answer comes: one of them may have taken its units out of the
    // shared cart already (the "Buy now" item is each tab's own, and an order leaves it only once)
    const taken = alreadyTaken(orderId) || (!boughtNow && takenOut(orderId));
    const beside = late && hasItems && !askedIds.some((id) => cartIds.includes(id)) && !chargedHere(orderId);
    const orderEmail = sentEmail(orderId) ?? sentTo ?? null;
    rememberPlacedEmail(orderId, orderEmail);
    rememberPlacedOrder(orderId, !boughtNow); // a page that breaks from here on says the order went through (src/ErrorScreen.tsx)
    orderPaid(orderId, orderIds); // paid: nothing of this tab is waiting any more, unless another payment of it is still being checked
    const after = taken ? from.lines : from.take(orderId, paid.items);
    const left = boughtNow ? now.fullCart.lines : after; // the confirmation leads back to the cart
    if (!late && pickup && offer) rememberPickup(orderId, offer); // a reload of the success page still says pickup
    if (beside) return setPaidBeside(orderId);
    setDone({ orderId, status, email: orderEmail, late, left: leftInCart(left, waitingList()), checkingItems: checksItemsFirst(paid) });
    // the order took stock: its quotes are history, and the shop's lists and product pages ask again when next shown
    client.removeQueries({ queryKey: ["cart", "quote"] });
    void client.invalidateQueries({ queryKey: ["products"] });
    void client.invalidateQueries({ queryKey: ["product"] });
    window.history.replaceState(null, "", `/checkout/success?order=${orderId}`);
    window.scrollTo({ top: 0 });
  };

  /** The money of an earlier or this very payment may still move: paying stops now, and the totals are asked for until it is settled. */
  const waitForNews = (words: string) => {
    chargeEndedAt.current = Date.now();
    setPayError("");
    setUnsure(words);
    void client.invalidateQueries({ queryKey: ["cart", "quote"] });
  };

  /** Paying stopped before anything was charged: why, and when the totals may have moved the summary asks for them again. */
  const refused = (e: unknown, otherwise: string) => {
    if (gone.current) return; // the buyer left before the charge: there is nobody to tell, and nothing to wait for
    if (e instanceof AlreadyPaid) return finish(e.payment, { late: true, askedIds: cartIds });
    setSettledNote("");
    if (unconfirmedBy(e)) {
      markChecked(heldNow()); // an earlier payment: this press made no order
      return waitForNews(e instanceof Error ? e.message : otherwise);
    }
    setPayError(e instanceof Error ? e.message : otherwise);
    if (totalsMovedBy(e) || noCertainAnswer(e)) void client.invalidateQueries({ queryKey: ["cart", "quote"] });
  };

  /**
   * Asks for the money of a checkout just made. From here until its answer it is waited on like an unsure payment, so whatever happens
   * to this page meanwhile (Back, a reload, a dropped connection, signing in or out), no checkout of this tab offers its items again
   * before the shop has said how it ended.
   */
  const charge = async (made: MadeCheckout, path: string, body: object, otherwise: string) => {
    // another tab asked for a payment of one of these items after this checkout was made: never two at once, nor a second one before
    // the shop has said here how that one ended
    const others = [...waitingList(), ...endedNow.current].filter((w) => w.order !== made.order);
    if (pendingHere(others, made.held.variationIds)) return waitForNews(CHECKING_HERE);
    // its own proof goes with it when the tab's is no longer the one (another PayPal window, an account change while one was open)
    const ownProof = made.holdToken && made.holdToken !== holdProof() ? { holdToken: made.holdToken } : {};
    const on = { order: made.order, email: made.email, ...made.held, ...ownProof };
    markWaiting(on);
    setCharging(made.order);
    if (gone.current) leftChargeMoved();
    const began = Date.now();
    const { paid, error } = await api<{ orderId?: number; status: string }>(path, { method: "POST", body: JSON.stringify(body) }).then(
      (answer) => ({ paid: answer, error: null }),
      (e: unknown) => ({ paid: null, error: e }),
    );
    chargeEndedAt.current = Date.now();
    setCharging(null);
    if (gone.current) {
      // the page open now asks the server how it ended; only a refusal the server doesn't report as a payment is settled here, and
      // what a paid one bought leaves the cart at once, whichever page of the shop is open
      if (paid?.orderId && markTaken(made.order))
        (made.held.buyNow ? lists.current.single : lists.current.fullCart).take(made.order, made.items);
      if (refusedForCertain(error) && !declinedBy(error)) letGo(on);
      return leftChargeMoved();
    }
    // (an answer cut off halfway names no order)
    if (paid?.orderId) return finish({ orderId: paid.orderId, status: paid.status, items: made.items }, { buyNow: !!made.held.buyNow });
    setSettledNote("");
    if (!refusedForCertain(error)) return waitForNews(unconfirmedBy(error) && error instanceof Error ? error.message : CHARGE_ANSWER_LOST);
    letGo(on);
    setUnsure("");
    setPayError(error instanceof Error ? error.message : otherwise);
    if (totalsMovedBy(error) || quoteAskedAt.current >= began) void client.invalidateQueries({ queryKey: ["cart", "quote"] });
  };

  /** The buyer pays for the items of this cart again without knowing how their earlier payment ended (PAY_AGAIN_RISK told them). */
  const payAgain = () => {
    for (const on of waitsHere(waitList, cartIds)) {
      takeOver(on);
      letGo(on);
    }
    setUnsure("");
    void client.invalidateQueries({ queryKey: ["cart", "quote"] });
    payHeadingRef.current?.focus({ preventScroll: true });
  };

  /**
   * News of the tab's unsure payments (./unsureNews.ts), from a quote about `askedIds`: a confirmation, or the end of a wait and what to
   * say about it.
   */
  const takeNews = (news: NewsAction, askedIds: string[], sentTo?: string) => {
    if (news.paid) return finish(news.paid, { late: true, askedIds, sentTo });
    if (news.endAll) stopWaiting();
    else for (const on of news.ended) stopWaiting(on);
    if (news.unanswered) markUnanswered(news.unanswered);
    if (news.answered) markAnswered(news.answered);
    if (news.unsure !== null) setUnsure(news.unsure);
    if (news.payError !== null) setPayError(news.payError);
    if (news.note) setSettledNote(news.note);
    if (news.askEach) void askedAbout.refetch();
    redraw((n) => n + 1);
  };

  /** PayPal's button was pressed: with details missing its window stays closed, and the shopper goes to the first of them. */
  const onPayPalPress = () => {
    if (formValid) return true;
    setTouched(true);
    setPayError("");
    stopForDetails();
    return false;
  };
  const onPayPalCreate = async () => {
    setPaying(true); // until the PayPal window is approved or closed
    try {
      const { made, paypalOrderId } = await createIntent();
      if (!paypalOrderId) throw new Error("PayPal checkout isn't active. Refresh and try again.");
      paypalMade.current.set(paypalOrderId, made);
      return paypalOrderId;
    } catch (e) {
      setPaying(false);
      refused(e, "Checkout failed.");
      throw e;
    }
  };
  const onPayPalError = useCallback((message: string) => {
    setPaying(false);
    setPayError(message);
  }, []);
  const onPayPalApprove = async (paypalOrderId: string) => {
    await charge(paypalMade.current.get(paypalOrderId)!, "/paypal/capture", { paypalOrderId }, "Payment couldn't be captured.");
    setPaying(false);
  };

  const onSquarePay = async (tokenize: (amountCents: number) => Promise<{ sourceId: string; verificationToken?: string }>) => {
    if (checking) return; // nothing is asked of the card while an earlier payment is being checked
    setTouched(true);
    setPayError("");
    if (!canPay || !quote) {
      stopForDetails();
      return;
    }
    setPaying(true);
    try {
      const token = await tokenize(quote.totalCents); // card errors surface before an order is created
      const { made } = await createIntent();
      const { sourceId, verificationToken } = token;
      await charge(made, "/square/payments", { orderId: made.order, email: email.trim(), sourceId, verificationToken }, "Payment failed.");
    } catch (e) {
      if (e instanceof WalletCancelled) return; // closed the Apple Pay / Google Pay / Afterpay sheet
      refused(e, "Payment failed.");
    } finally {
      setPaying(false);
    }
  };

  /** A local copy of the shop with no payment keys: the order completes as a paid one would, with no money involved. */
  const onTestPay = async () => {
    if (checking) return;
    setTouched(true);
    setPayError("");
    if (!canPay) {
      stopForDetails();
      return;
    }
    setPaying(true);
    try {
      const { made } = await createIntent();
      await charge(made, "/checkout/test-payment", { orderId: made.order, email: email.trim() }, "The test payment failed.");
    } catch (e) {
      refused(e, "The test payment failed.");
    } finally {
      setPaying(false);
    }
  };

  // How this tab's earlier unsure payment stands, from each fresh quote (./paymentSettled.ts): while it is checked the tab waits and
  // keeps its proof; once it went through the buyer ends where a normal payment ends; once it didn't, they are told so, once.
  useEffect(() => {
    if (!answer || paying || done) return;
    if (priced.dataUpdatedAt < chargeEndedAt.current) return; // it may speak of the charge that just ended: the next answer says
    // what this answer was asked about: only a quote of the waited-on payment's items or code can say how it ended
    const asked = JSON.parse(askedKey) as { items: { variationId: string }[]; discountCode?: string };
    const about: Held = {
      variationIds: asked.items.map((i) => i.variationId),
      code: asked.discountCode ?? null,
      ...(buyingNow ? { buyNow: true } : {}),
    };
    if (answer.paymentChecking) {
      markChecked(about);
      // the checking message is the one thing said now: a provider error from the press that led here goes
      setPayError("");
      return;
    }
    if (setAsideItems() && !waitingList().length) return setUnsure(""); // signed out: nothing this tab may ask about is waiting
    const news = cartNews(answer, { list: waitingList(), order: tabOrder(), unsure, about });
    if (news) takeNews(news, about.variationIds);
    // takeNews and unsure are read as they are when a new answer comes, or when the payment it waited for has answered
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answer, priced.dataUpdatedAt, askedKey, paying]);

  // What each waited-on payment's own quote says (./unsureNews.ts entryNews): the first that went through leads to its confirmation.
  useEffect(() => {
    if (!askedAbout.data || paying || done) return;
    for (const asked of askedAbout.data) {
      if (!asked) continue;
      const same = (w: WaitingOn) => sameWait(w, asked.on);
      const waited = waitingList().some(same);
      if (!waited && !endedElsewhere.some(same)) continue; // already settled meanwhile
      const news = entryNews(asked.fresh, asked.on);
      if (!news) continue;
      if (!waited) {
        setEndedElsewhere((list) => list.filter((w) => !same(w)));
        if (news.unanswered) continue; // the shop doesn't say how it ended: the tab that stopped waiting knows, and Pay is on again
      }
      takeNews(news, asked.on.variationIds, asked.on.email);
      if (news.paid || news.endAll) return;
    }
    // takeNews is read as it is when a new answer comes, or when the payment it waited for has answered
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askedAbout.dataUpdatedAt, paying]);

  // A charge asked for by a checkout page the buyer has left began or ended: how it stands is asked at once.
  useEffect(
    () =>
      onLeftCharge(() => {
        redraw((n) => n + 1);
        void client.invalidateQueries({ queryKey: ["cart"] });
      }),
    [client],
  );

  // Another tab began to wait on a payment, or stopped: this page holds Pay, or offers it again, with it. How one ended is asked of the
  // shop, which tells this page what it told that tab; an answer asked for before then may still call it unsettled, so it is dropped.
  const payingNow = useRef(paying);
  payingNow.current = paying;
  useEffect(
    () =>
      onWaitsChange((ended) => {
        redraw((n) => n + 1);
        if (!ended.length) return;
        setUnsure("");
        setEndedElsewhere((list) => [...list, ...ended.filter((w) => !orderUnsure(w)).map((w) => ({ ...w, unansweredSince: undefined }))]);
        // (a payment under way here is left alone: its own answer asks again)
        if (!payingNow.current)
          void client.cancelQueries({ queryKey: ["cart"] }).then(() => client.invalidateQueries({ queryKey: ["cart"] }));
      }),
    [client],
  );

  // What this page said about a payment belongs to whoever was signed in: none of it is said to the next person (or, signed out,
  // the page says only that they were signed out). Signed in again as the same person, the totals are asked for again at once.
  const shownFor = useRef(account);
  useEffect(() => {
    if (shownFor.current === account) return;
    shownFor.current = account;
    setUnsure("");
    setSettledNote("");
    setPaidBeside(null);
    setEndedElsewhere([]);
    setPayError("");
    void client.invalidateQueries({ queryKey: ["cart"] });
  }, [account, client]);

  // A pay button that turns itself off leaves the keyboard on the page's body: after a payment attempt it goes somewhere sensible
  // instead. The "still checking" message and the "didn't go through" sentence are announced once by their live region, so the
  // keyboard goes to the Payment heading above them rather than onto them (which would read them twice); the heading stays when
  // the message goes. Signed out, the pay controls are hidden with whatever had the keyboard in them: it goes to the way back in, also
  // from the heading it was put on.
  useEffect(() => {
    const at = document.activeElement as HTMLButtonElement | null;
    const toSignIn = signedOutHere && [payHeadingRef, payControlsRef].some((r) => r.current?.contains(at));
    if (!touched && !toSignIn && !signInOpen) return;
    if (at && at !== document.body && !at.disabled && !toSignIn) return;
    ((signedOutHere && signInButtonRef.current) || (checking || settledNote ? payHeadingRef : payErrorRef).current)?.focus();
  }, [touched, checking, signedOutHere, signInOpen, settledNote, payError]);
  // The page was loaded (or reloaded) while an earlier payment is being checked: the keyboard starts at the Payment heading, above the
  // message that says so, instead of at the top of the page. Once at most, without scrolling, and only while the buyer has done nothing
  // here yet and nothing else has the keyboard. The first totals that come without a check end it: one that begins later is not this.
  const opening = useRef(true);
  useEffect(() => {
    const acted = () => {
      opening.current = false;
    };
    const inputs = ["pointerdown", "touchstart", "wheel", "keydown", "click"] as const;
    for (const type of inputs) window.addEventListener(type, acted, { capture: true, passive: true });
    return () => {
      for (const type of inputs) window.removeEventListener(type, acted, true);
    };
  }, []);
  const hasTotals = !!quote;
  useEffect(() => {
    if (!opening.current) return;
    if (!checking) {
      if (hasTotals) opening.current = false;
      return;
    }
    const heading = payHeadingRef.current;
    if (!heading) return; // the cart is still being put back
    opening.current = false;
    const at = document.activeElement;
    // opened from inside the shop, the focus goes to the page's title (RouteAnnouncer)
    if (movedInApp() || (at && at !== document.body)) return;
    heading.focus({ preventScroll: true });
  }, [checking, hasTotals, restoring]);
  // the button that opened the sign-in form goes away with the press
  useEffect(() => {
    if (signInOpen) signInFormRef.current?.focus();
  }, [signInOpen]);

  if (done)
    return (
      <Success
        late={done.late}
        left={done.left}
        checkingItems={done.checkingItems}
        onBack={() => {
          // back to the cart that is left: what this page said before the confirmation is no longer true of it
          setDone(null);
          setUnsure("");
          setSettledNote("");
          setPaidBeside(null);
          setEndedElsewhere([]);
          setPayError("");
          setCodeOff(null);
          setLostOption(null);
        }}
        orderId={done.orderId}
        preorder={done.status === "preorder_reserved"}
        email={done.email ?? email}
        pickupInstructions={!done.late && pickup ? offer : null}
      />
    );
  if (returning)
    return (
      <Success
        reloaded
        orderId={returning}
        preorder={false}
        email={placedEmail(returning) ?? email}
        pickupInstructions={recalledPickup(returning)}
      />
    );

  const regions = ship.country === "CA" ? PROVINCES : STATES;
  const show = (errs: Partial<Record<keyof Address, string>>, prefix: string, k: keyof Address) =>
    // a postal code that isn't in the province chosen shows as soon as it's typed (RegionNote says why)
    blurred.has(fieldId(prefix, k)) || (k === "postalCode" && regionMismatch(prefix === "shipping" ? ship : bill)) ? errs[k] : undefined;
  // a quote that could price nothing (the one item left was refused) has no totals to show: its zeros are nobody's price
  const totals = quote?.lines.length ? quote : null;
  // free shipping is judged on the goods after any discount (as the server prices it)
  const goods = (totals?.subtotalCents ?? cart.subtotal) - (totals?.discountCents ?? 0);
  const options = quote?.shippingOptions ?? [];
  const chosen = quote?.shippingOption ?? null;
  // ...or given by the code, whatever the goods come to
  const freeByCode = !!quote?.discount?.freeShipping;
  const freeLeft = config && !freeByCode ? Math.max(config.freeShippingThresholdCents - goods, 0) : 0;

  const shipOk = Object.keys(shipErrors).length === 0;
  const itemCount = cart.lines.reduce((n, l) => n + l.quantity, 0);
  const threshold = config?.freeShippingThresholdCents ?? 7500;
  const offersFree = threshold > 0; // 0: the shop offers no free shipping, so only a code gives it
  const subtotal = totals?.subtotalCents ?? cart.subtotal;
  const totalLabel = totals ? price(totals.totalCents) : "—";

  // Nothing to buy now (removed here, or opened with no item): the cart's checkout instead. Once an order took the item, from this tab
  // or another, the page says so below: a checkout for one item never turns into one for the whole cart by itself. Neither while this
  // page is paying: the card form or PayPal window stays until the payment has answered.
  const ordered = buyingNow && single.ordered;
  if (buyingNow && cart.lines.length === 0 && !ordered && !paying) return <Navigate to="/checkout" replace />;
  if (restoring) {
    return (
      <div className="sh co">
        <div className="co-empty">
          <img src={MASCOT} alt="" />
          <h1 className="sh-display">Getting your cart back…</h1>
        </div>
      </div>
    );
  }
  // signed out while a payment was checked: signing in again here is the way to see how it ended
  const signInButton = !signInOpen && (
    <button type="button" className="co-link" ref={signInButtonRef} onClick={() => setSignInOpen(true)}>
      Sign in again
    </button>
  );
  const signInForm = signInOpen && (
    <div className="co-signin-again" role="group" aria-label="Sign in again" tabIndex={-1} ref={signInFormRef}>
      <Suspense fallback={null}>
        <SignInPanel compact returnPath="/checkout" />
      </Suspense>
    </div>
  );
  if (cart.lines.length === 0 && !paying) {
    const waitingWords = emptyCartWords(waitList);
    return (
      <div className="sh co">
        <header className="co-bar">
          <div className="co-bar__row">
            <a href="/" className="co-logo">
              <ShopLogo />
            </a>
          </div>
        </header>
        <div className="co-empty">
          <img src={MASCOTS.clover} alt="" />
          <h1 className="sh-display" ref={emptyHeadingRef} tabIndex={-1} data-focus-start="">
            {ordered ? "You've already ordered this item" : "Your cart is empty"}
          </h1>
          <p>
            {ordered
              ? "There's nothing more to pay for it here. To buy another one, press Buy now on its page again."
              : "Add something from the shop and come back here to check out."}
          </p>
          <div className="co-empty__news" role="status">
            {waitingWords && (
              <div className="co-alert co-alert--warn">
                {waitingWords} {waitingWords === UNANSWERED_EMPTY ? <WriteToUs about={waitList} /> : UPDATES_ITSELF}
              </div>
            )}
            {setAside && (
              <div className="co-alert co-alert--warn">
                {SIGNED_OUT_EMPTY} {signInButton}
              </div>
            )}
            {settledNote && <SettledNote words={noteWords(settledNote, waitList, "unpayable")} />}
            {paidBeside && <PaidBeside order={paidBeside} />}
          </div>
          {setAside && signInForm}
          <a href="/" className="sh-btn">
            Back to the shop
          </a>
          {ordered && fullCart.count > 0 && (
            <a href="/checkout" className="sh-btn sh-btn--ghost">
              Check out your cart
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="sh co">
      <div className="co-split">
        <main className="co-main">
          <div className="co-main__inner">
            <header className="co-top">
              <a href="/" className="co-logo">
                <ShopLogo />
              </a>
              <a href="/" className="co-back">
                ← Continue shopping
              </a>
            </header>

            <div className="co-heading">
              <h1 className="sh-display co-title">Checkout</h1>
              <ol className="co-steps" aria-label="Progress">
                <li className={emailOk ? "is-done" : ""}>
                  <span>{emailOk ? "✓" : "1"}</span>Contact
                </li>
                <li className={shipOk ? "is-done" : ""}>
                  <span>{shipOk ? "✓" : "2"}</span>
                  {pickup ? "Pickup" : "Shipping"}
                </li>
                <li className={canPay ? "is-done" : ""}>
                  <span>{canPay ? "✓" : "3"}</span>Payment
                </li>
              </ol>
            </div>

            <section className="co-section" aria-labelledby="co-h-contact">
              <h2 id="co-h-contact">
                <i>1</i>Contact
              </h2>
              <div className="co-fields">
                <Field
                  id={fieldId("contact", "email")}
                  label="Email"
                  className="co-c3"
                  error={blurred.has(fieldId("contact", "email")) && !emailOk ? "Enter a valid email" : undefined}
                  required
                >
                  <input
                    className="sh-input"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onFocus={() => setTypingEmail(true)}
                    onBlur={() => {
                      setTypingEmail(false);
                      leave(fieldId("contact", "email"));
                    }}
                    placeholder="you@example.com"
                  />
                </Field>
                <Field
                  id={fieldId("shipping", "phone")}
                  label={pickup ? "Phone" : "Phone (optional)"}
                  className="co-c3"
                  error={pickup ? show(shipErrors, "shipping", "phone") : undefined}
                  required={pickup}
                >
                  {(control) => (
                    // Canada and the US share +1, so it's shown, not chosen; the box holds the local number
                    <div className="co-phone">
                      <span className="co-phone__code" title="Canada and the US">
                        +1
                      </span>
                      <input
                        {...control}
                        className="sh-input"
                        type="tel"
                        autoComplete="tel"
                        inputMode="tel"
                        placeholder="416-555-0123"
                        aria-label="Phone number after +1"
                        value={ship.phone}
                        onChange={(e) => setShip({ ...ship, phone: localPhone(e.target.value) })}
                        onBlur={() => leave(fieldId("shipping", "phone"))}
                      />
                    </div>
                  )}
                </Field>
              </div>
              <p className="co-note">
                Your receipt and {pickup ? "order" : "shipping"} updates go here.
                {!auth.email && " Sign in from the shop to save orders to your account."}
              </p>
              <label className="co-check co-remind">
                <input type="checkbox" checked={remind} onChange={(e) => setRemind(e.target.checked)} />
                <span>
                  Email me my cart if I don't finish <span className="co-note">(one reminder a few hours later; stop any time)</span>
                </span>
              </label>
            </section>

            <section className="co-section" aria-labelledby="co-h-ship">
              <h2 id="co-h-ship">
                <i>2</i>
                {pickup ? "Pickup" : "Shipping"}
              </h2>
              <DeliveryChoice
                offer={offer}
                delivery={delivery}
                onChange={(to) => {
                  setDelivery(to);
                  setLostOption(null);
                }}
                hasPreorder={hasPreorder}
              />
              {pickup ? (
                <PickupContact
                  value={ship}
                  onChange={(patch) => setShip({ ...ship, ...patch })}
                  errors={(k) => show(shipErrors, "shipping", k)}
                  onBlur={(k) => leave(fieldId("shipping", k))}
                />
              ) : (
                <AddressForm
                  value={ship}
                  onChange={setShip}
                  errors={(k) => show(shipErrors, "shipping", k)}
                  onBlur={(k) => leave(fieldId("shipping", k))}
                  regions={regions}
                  prefix="shipping"
                  phone={false}
                />
              )}
              {auth.email && !pickup && (
                <label className="co-check">
                  <input type="checkbox" checked={saveForNext} onChange={(e) => setSaveForNext(e.target.checked)} />
                  <span>Save this address and phone for next time</span>
                </label>
              )}
              {!pickup && <h3>Delivery</h3>}
              {pickup ? null : options.length ? (
                <div className="co-methods" role="radiogroup" aria-label="Delivery">
                  {options.map((o) => {
                    const on = (chosen?.id ?? options[0]!.id) === o.id;
                    return (
                      <label key={o.id} className={`co-method ${on ? "is-active" : ""}`}>
                        <input
                          type="radio"
                          name="method"
                          checked={on}
                          onChange={() => {
                            pickedName.current = optionName(o);
                            setPicked(o.id);
                          }}
                          onClick={() => setLostOption(null)} // also a press on the one already selected
                        />
                        <span className="co-method__main">
                          <b>{optionName(o)}</b>
                          <span>{optionTime(o)}</span>
                        </span>
                        <b className="co-method__price">
                          {o.cents === 0 ? "Free" : price(o.cents)}
                          {o.cents !== o.fullCents && o.cents > 0 && <s className="co-method__was">{price(o.fullCents)}</s>}
                        </b>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="co-note">{quoting ? "Finding delivery options…" : "Delivery options show once your cart is priced."}</p>
              )}
              {quoteProblem && optionGone && <p className="co-note">{optionGone}</p>}
              {!pickup && isOn("holidayNotice") && cart.lines.every((l) => !l.isPreorder) && (
                <HolidayNotice where="checkout" choices={checkoutChoices(options, ship.country)} />
              )}
              {!pickup && !quote?.shippingLive && !postalReady && (
                <p className="co-note">Enter your postal code to see couriers and delivery times for your address.</p>
              )}
              {!pickup && freeLeft > 0 && <p className="co-note">Add {price(freeLeft)} more for free shipping.</p>}
              {!pickup && quote?.shippingLive && (freeByCode || (offersFree && freeLeft === 0)) && options.length > 1 && (
                <p className="co-note">The cheapest courier is free on this order; faster ones cost only the difference.</p>
              )}
              <GiftFields value={gift} onChange={setGift} />
            </section>

            <section className="co-section" aria-labelledby="co-h-pay">
              <h2 id="co-h-pay" tabIndex={-1} ref={payHeadingRef}>
                <i>3</i>Payment
              </h2>
              <div className="co-accepted" aria-label="Accepted payment methods">
                {(config?.provider === "test"
                  ? ["Test payment"]
                  : config?.provider === "square"
                    ? ["Visa", "Mastercard", "Amex", "Debit", ...squareExtras]
                    : ["PayPal", "Visa", "Mastercard", "Amex"]
                ).map((m) => (
                  <span key={m}>{m}</span>
                ))}
                <span className="co-accepted__note">All transactions are encrypted.</span>
              </div>
              {configError ? (
                <div className="co-alert">
                  {configError} Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> and we'll send you an invoice.
                </div>
              ) : !config ? (
                <div className="sh-skeleton" style={{ height: 48 }} />
              ) : (
                <div className="co-paybox">
                  {listed.length > 0 && <FieldProblems problems={listed} />}
                  {isOn("checkoutTruth") && ship.country === "US" && <UsDutiesNote byPay />}
                  {quoteProblem && (
                    <QuoteProblem
                      id={`${reasonId}-quote`}
                      optionGone={optionGone}
                      codeOff={codeOff ? codeTakenOff(codeOff.code, codeOff.why, totals ? totalLabel : "") : ""}
                      warnings={warnings}
                      error={quoteError}
                      onUpdate={updateByPay}
                      onRetry={retryQuote}
                    />
                  )}
                  {/* hidden, not taken out, while signed out: Square's card form stays as it was for when the buyer is back */}
                  <div hidden={signedOutHere} ref={payControlsRef}>
                    {config.provider === "paypal" && config.paypalClientId ? (
                      <PayPalPay
                        clientId={config.paypalClientId}
                        disabled={!quoteOk || quoting}
                        charging={charging !== null}
                        onPress={onPayPalPress}
                        createOrder={onPayPalCreate}
                        onApprove={onPayPalApprove}
                        onCancel={() => setPaying(false)}
                        onError={onPayPalError}
                      />
                    ) : config.provider === "test" ? (
                      <div className="co-testpay">
                        <p className="co-note">
                          <b>Test payment.</b> This is a local copy of the shop with no payment keys, so no card is asked for and no money
                          moves. The order is completed like a paid one.
                        </p>
                        <button
                          type="button"
                          className="sh-btn co-testpay__btn"
                          disabled={!quoteOk || quoting}
                          aria-describedby={payReason}
                          onClick={() => void onTestPay()}
                        >
                          {repricing ? "Updating totals…" : `Place order: ${totalLabel} (test, no money)`}
                        </button>
                      </div>
                    ) : config.provider === "square" ? (
                      <SquarePay
                        config={config}
                        disabled={!quoteOk || quoting}
                        repricing={repricing}
                        describedBy={payReason}
                        amountLabel={totalLabel}
                        amountCents={quote?.totalCents ?? null}
                        onMethods={setSquareExtras}
                        pay={onSquarePay}
                        onError={setPayError}
                        billing={billingContact()}
                      />
                    ) : (
                      <div className="co-alert">
                        Online payment isn't available right now. Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
                      </div>
                    )}
                  </div>
                  {!canPay &&
                    hint &&
                    hint !== payError &&
                    ((config.provider === "paypal" && config.paypalClientId) ||
                      config.provider === "square" ||
                      config.provider === "test") && (
                      <p className="co-note co-hint" aria-live="polite" id={`${reasonId}-hint`}>
                        {hint}
                      </p>
                    )}
                  {/* on the page from the start and empty, so each message put into it is announced once */}
                  <div role="status">
                    {checking && (
                      <div className="co-alert co-alert--warn" id={`${reasonId}-checking`}>
                        {checkingText}{" "}
                        {signedOutHere ? (
                          signInButton
                        ) : checkingText === UNANSWERED_HERE ? (
                          <>
                            <WriteToUs about={waitsHere(waitList, cartIds)} />
                            <div>
                              {PAY_AGAIN_RISK}{" "}
                              <button type="button" className="co-link" onClick={payAgain}>
                                Let me pay again
                              </button>
                            </div>
                          </>
                        ) : (
                          UPDATES_ITSELF
                        )}
                      </div>
                    )}
                    {settledNote && !checking && (
                      <SettledNote
                        words={noteWords(settledNote, waitList, warnings.length ? "changed" : quoteError ? "unpayable" : "payable")}
                      />
                    )}
                    {paidBeside && <PaidBeside order={paidBeside} />}
                  </div>
                  {signedOutHere && signInForm}
                  {payError && (
                    <div className="co-alert co-alert--error" role="alert" tabIndex={-1} ref={payErrorRef}>
                      {payError}
                    </div>
                  )}
                </div>
              )}
              {!pickup && <h3>Billing address</h3>}
              {!pickup && (
                <label className="co-check">
                  <input type="checkbox" checked={billingSame} onChange={(e) => setBillingSame(e.target.checked)} />
                  Same as the shipping address
                </label>
              )}
              {!billingSame && !pickup && (
                <AddressForm
                  value={bill}
                  onChange={setBill}
                  errors={(k) => show(billErrors, "billing", k)}
                  onBlur={(k) => leave(fieldId("billing", k))}
                  regions={bill.country === "CA" ? PROVINCES : STATES}
                  prefix="billing"
                  phone={false}
                />
              )}
              <p className="co-note">Charged in CAD.{hasPreorder && " Pre-order items are charged now and ship on release."}</p>
            </section>

            <footer className="co-foot">
              <a href="/terms">Terms of service</a>
              <a href="/privacy">Privacy policy</a>
              <a href={`mailto:${SUPPORT_EMAIL}`}>Need help? {SUPPORT_EMAIL}</a>
            </footer>
          </div>
        </main>

        <aside className="co-aside" aria-label="Order summary">
          <div className="co-aside__inner">
            <button type="button" className="co-aside__toggle" onClick={() => setSummaryOpen((o) => !o)} aria-expanded={summaryOpen}>
              <span>
                {summaryOpen ? "Hide" : "Show"} order summary <i>{summaryOpen ? "▴" : "▾"}</i>
                {/* the marker points into the folded summary; the summary is not opened for the shopper, because on a phone it
                    sits above the form and opening it can push the Pay button they are looking at off the screen */}
                {quoteProblem && (
                  <em className="co-aside__flag" role="img" aria-label="Needs your attention">
                    !
                  </em>
                )}
              </span>
              <b>{totalLabel}</b>
            </button>
            <div className={`co-aside__body ${summaryOpen ? "is-open" : ""}`}>
              <div className="co-summary-head">
                <h2>Order summary</h2>
                <span className="co-note">
                  {itemCount} item{itemCount === 1 ? "" : "s"}
                </span>
              </div>
              {buyingNow && (
                <p className="co-note co-buynow">
                  Buying just this item. Your cart is kept for later
                  {fullCart.count > 0 && (
                    <>
                      {" "}
                      (<a href="/checkout">check out the cart instead</a>)
                    </>
                  )}
                  .
                </p>
              )}
              <div className="co-lines">
                {cart.lines.map((l) => {
                  // Quantities come straight from the cart so the steppers respond at once; prices from the server's quote once it lands.
                  const unit = quote?.lines.find((q) => q.variationId === l.variationId)?.unitPriceCents ?? l.unitPriceCents;
                  return (
                    <div key={l.variationId} className="co-line">
                      <div className={`sh-thumb ${l.imageUrl ? "" : "sh-ph sh-ph--sm"}`} style={{ width: 68, height: 68 }}>
                        {l.imageUrl && <img {...framedPhoto(l.imageUrl, 136, !!l.imageCutout, l.imageFrame, l.itemId)} alt="" />}
                      </div>
                      <div className="co-line__main">
                        <span className="co-line__name">{l.name}</span>
                        {l.isPreorder && <span className="co-pre">Pre-order</span>}
                        <div className="co-qty" aria-label={`Quantity for ${l.name}`}>
                          <button type="button" onClick={() => changeQty(l, l.quantity - 1)} aria-label="Decrease">
                            −
                          </button>
                          <span>{l.quantity}</span>
                          <button
                            type="button"
                            onClick={() => changeQty(l, l.quantity + 1)}
                            aria-label="Increase"
                            disabled={l.quantity >= lineCap(l)}
                          >
                            +
                          </button>
                          <button type="button" className="co-qty__remove" onClick={() => changeQty(l, 0)}>
                            Remove
                          </button>
                        </div>
                      </div>
                      <b className="co-line__price">{price(unit * l.quantity)}</b>
                    </div>
                  );
                })}
              </div>
              {warnings.length > 0 && (
                <div className="co-alert co-alert--warn">
                  <CartChanged warnings={warnings} onUpdate={updateCart} />
                </div>
              )}
              {quoteError && <div className="co-alert co-alert--error">{quoteError}</div>}
              {(offersFree || freeByCode) && (
                <div className="co-meter" hidden={pickup}>
                  <span>
                    {offersFree && goods >= threshold ? (
                      <b>You've unlocked free standard shipping 🎉</b>
                    ) : freeByCode ? (
                      <b>Your code gives you free standard shipping</b>
                    ) : (
                      <>
                        Add <b>{price(threshold - goods)}</b> more for free standard shipping
                      </>
                    )}
                  </span>
                  <div className="co-meter__bar">
                    <i style={{ width: `${freeByCode ? 100 : Math.min(goods / threshold, 1) * 100}%` }} />
                  </div>
                </div>
              )}
              {!buyingNow && <CheckoutAddOns itemIds={cart.lines.map((l) => l.itemId)} currency="CAD" onAdd={(p) => fullCart.add(p, 1)} />}
              <DiscountBox
                applied={quote?.discount ?? null}
                value={codeInput}
                onChange={(typed) => {
                  setCodeInput(typed);
                  if (refusedForPickup.current) refusedForPickup.current = { code: "" };
                }}
                message={codeMessage}
                note={isOn("checkoutTruth") ? codeLosesFreeShipping(quote, threshold, pickup, price) : null}
                busy={quoting && !!appliedCode && !quote?.discount}
                onApply={() => {
                  const code = codeInput.trim();
                  if (!code) return;
                  setCodeMessage("");
                  setCodeOff(null);
                  codeApplied.current = false;
                  refusedForPickup.current = null;
                  setAppliedCode(code);
                }}
                onRemove={() => {
                  setAppliedCode("");
                  setCodeInput("");
                  setCodeMessage("");
                }}
              />
              <div className="co-totals">
                <Row label="Subtotal" value={price(subtotal)} />
                {!!quote?.discountCents && (
                  <Row label={`Discount${quote.discount ? ` (${quote.discount.code})` : ""}`} value={`−${price(quote.discountCents)}`} />
                )}
                {freeByCode && <Row label={`Code (${quote!.discount!.code})`} value="Free shipping" />}
                <Row
                  label={pickup ? "Pickup in Calgary" : `Shipping${chosen ? ` (${optionName(chosen)})` : ""}`}
                  value={totals ? (totals.shippingCents ? price(totals.shippingCents) : "Free") : "—"}
                />
                <Row label="Tax" value={totals ? price(totals.taxCents) : "—"} />
                <Row label="Total" value={totalLabel} strong />
                {isOn("checkoutTruth") && ship.country === "US" && <UsDutiesNote />}
                {isOn("rewards") && !!quote?.rewardPoints && (
                  <p className="co-note">
                    ★{" "}
                    {auth.session ? (
                      <>
                        You'll earn <b>{quote.rewardPoints.toLocaleString("en-CA")} points</b>, usable once your order has shipped and its
                        return window has passed.
                      </>
                    ) : (
                      <>
                        Signed-in customers earn <b>{quote.rewardPoints.toLocaleString("en-CA")} points</b> on this order.
                      </>
                    )}
                  </p>
                )}
                {quoting && <p className="co-note">Updating totals…</p>}
              </div>
              <ul className="co-trust">
                <li>
                  <span>🔒</span>Encrypted, secure checkout
                </li>
                {pickup ? (
                  <li className="co-trust__pickup">
                    <span>📍</span>Picked up in Calgary: we'll email you when it's ready
                  </li>
                ) : (
                  <li>
                    <span>📦</span>Tracked shipping across Canada and the US
                  </li>
                )}
                {/* only for a cart with a pre-order; a pickup cart never holds one (those can only be shipped: PickupAndGift.tsx) */}
                {hasPreorder && !pickup && (
                  <li>
                    <span>🎁</span>Pre-orders are reserved now and ship on release
                  </li>
                )}
              </ul>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** The shop's address, after words that end by asking the buyer to write to us, with the orders to name (those known for certain). */
function WriteToUs({ about = [] }: { about?: WaitingOn[] }) {
  const orders = about.filter((w) => !orderUnsure(w)).map((w) => `#${w.order}`);
  const named = `order${orders.length === 1 ? "" : "s"} ${orders.join(", ")}`;
  return (
    <>
      <a href={`mailto:${SUPPORT_EMAIL}${orders.length ? `?subject=${encodeURIComponent(`Payment for ${named}`)}` : ""}`}>
        {SUPPORT_EMAIL}
      </a>
      {orders.length > 0 && ` (${named})`}.
    </>
  );
}

/** How an earlier payment's check ended, said once (./unsureNews.ts noteWords). */
function SettledNote({ words }: { words: string }) {
  return (
    <div className="co-alert">
      {words} {words === CHECK_ENDED && <WriteToUs />}
    </div>
  );
}

/** An earlier payment, for nothing on this page, went through: which order it is, and the way to it. */
function PaidBeside({ order }: { order: number }) {
  return (
    <div className="co-alert">
      {PAID_BESIDE} <a href={`/checkout/success?order=${order}`}>See order #{order}</a>
    </div>
  );
}

/** "Discount code" in the order summary: type a code and apply it, or see the one that applies and remove it. */
function DiscountBox({
  applied,
  value,
  onChange,
  message,
  note = null,
  busy,
  onApply,
  onRemove,
}: {
  applied: { code: string; label: string } | null;
  value: string;
  onChange: (v: string) => void;
  message: string;
  /** A plain line under the applied code (that it costs the free shipping), or null. */
  note?: string | null;
  busy: boolean;
  onApply: () => void;
  onRemove: () => void;
}) {
  // What the shopper just asked for: when the quote that answers it swaps this box, it is said, and the keyboard goes to the control
  // that took the place of theirs (unless they moved on meanwhile). A code that comes or goes for another reason does neither.
  const asked = useRef<{ to: "apply" } | { to: "remove"; code: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const appliedText = applied ? [`Code ${applied.code} applied: ${applied.label}.`, note].filter(Boolean).join(" ") : "";
  const isApplied = !!applied;
  useEffect(() => {
    const act = asked.current;
    if (!act || isApplied !== (act.to === "apply")) return;
    asked.current = null;
    announce(act.to === "apply" ? appliedText : `Code ${act.code} removed.`);
    const at = document.activeElement;
    if (!at || at === document.body) (isApplied ? removeButton : input).current?.focus({ preventScroll: true });
    // the words are those of the quote that swapped the box
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isApplied]);
  useEffect(() => {
    if (message) asked.current = null; // refused: a later change of the code is not this press's
  }, [message]);

  if (applied)
    return (
      <>
        <div className="co-code is-applied">
          <span>
            ✓ <b>{applied.code}</b> · {applied.label}
          </span>
          <button
            type="button"
            className="co-link"
            ref={removeButton}
            aria-label={`Remove code ${applied.code}`}
            onClick={() => {
              asked.current = { to: "remove", code: applied.code };
              onRemove();
            }}
          >
            Remove
          </button>
        </div>
        {note && <p className="co-note co-code__note">{note}</p>}
      </>
    );
  return (
    <div className="co-code">
      <form
        className="co-code__row"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) asked.current = { to: "apply" };
          onApply();
        }}
      >
        <input
          className="sh-input"
          ref={input}
          value={value}
          onChange={(e) => {
            asked.current = null;
            onChange(e.target.value);
          }}
          placeholder="Discount code"
          aria-label="Discount code"
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={40}
        />
        <button type="submit" className="sh-btn sh-btn--ghost" disabled={!value.trim() || busy}>
          {busy ? "Checking…" : "Apply"}
        </button>
      </form>
      {message && (
        <p className="co-code__msg" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`co-row ${strong ? "co-row--total" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function AddressForm({
  value,
  onChange,
  errors,
  onBlur,
  regions,
  prefix,
  phone = true,
}: {
  value: Address;
  onChange: (a: Address) => void;
  errors: (k: keyof Address) => string | undefined;
  onBlur: (k: keyof Address) => void;
  regions: [string, string][];
  prefix: string;
  phone?: boolean;
}) {
  const set = (k: keyof Address) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    // phone and postal code take their usual shape as they're typed (formatInput.ts)
    const typed = e.target.value;
    const shaped = k === "phone" ? formatPhone(typed) : k === "postalCode" ? formatPostal(typed, value.country) : typed;
    const next = { ...value, [k]: shaped } as Address;
    if (k === "country") {
      next.province = typed === "CA" ? "AB" : ""; // a state is never chosen for the shopper
      next.postalCode = formatPostal(value.postalCode, typed as Address["country"]);
    }
    onChange(next);
  };
  const ac = (s: string) => `${prefix} ${s}`;
  const left = (k: keyof Address) => () => onBlur(k);
  return (
    <div className="co-fields">
      <Field label="Country" className="co-c6">
        <select className="sh-input" value={value.country} onChange={set("country")} autoComplete={ac("country")}>
          <option value="CA">Canada</option>
          <option value="US">United States</option>
        </select>
      </Field>
      <Field id={fieldId(prefix, "firstName")} label="First name" className="co-c3" error={errors("firstName")} required>
        <input
          className="sh-input"
          value={value.firstName}
          onChange={set("firstName")}
          onBlur={left("firstName")}
          autoComplete={ac("given-name")}
        />
      </Field>
      <Field id={fieldId(prefix, "lastName")} label="Last name" className="co-c3" error={errors("lastName")} required>
        <input
          className="sh-input"
          value={value.lastName}
          onChange={set("lastName")}
          onBlur={left("lastName")}
          autoComplete={ac("family-name")}
        />
      </Field>
      <Field id={fieldId(prefix, "address1")} label="Address" className="co-c6" error={errors("address1")} required>
        <input
          className="sh-input"
          value={value.address1}
          onChange={set("address1")}
          onBlur={left("address1")}
          autoComplete={ac("address-line1")}
          placeholder="Street and number"
        />
      </Field>
      <Field label="Apartment, suite, etc. (optional)" className="co-c6">
        <input className="sh-input" value={value.address2} onChange={set("address2")} autoComplete={ac("address-line2")} />
      </Field>
      <Field id={fieldId(prefix, "city")} label="City" className="co-c2" error={errors("city")} required>
        <input className="sh-input" value={value.city} onChange={set("city")} onBlur={left("city")} autoComplete={ac("address-level2")} />
      </Field>
      <Field
        id={fieldId(prefix, "province")}
        label={value.country === "CA" ? "Province" : "State"}
        className="co-c2"
        error={errors("province")}
        required
      >
        <select
          className="sh-input"
          value={value.province}
          onChange={set("province")}
          onBlur={left("province")}
          autoComplete={ac("address-level1")}
        >
          {value.country === "US" && (
            <option value="" disabled>
              Choose a state
            </option>
          )}
          {regions.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </Field>
      <Field
        id={fieldId(prefix, "postalCode")}
        label={value.country === "CA" ? "Postal code" : "ZIP code"}
        className="co-c2"
        error={errors("postalCode")}
        describedBy={regionMismatch(value) ? regionNoteId(prefix) : undefined}
        required
      >
        <input
          className="sh-input"
          value={value.postalCode}
          onChange={set("postalCode")}
          onBlur={left("postalCode")}
          autoComplete={ac("postal-code")}
          autoCapitalize="characters"
          inputMode={value.country === "US" ? "numeric" : "text"}
          placeholder={value.country === "CA" ? "A1A 1A1" : "12345"}
        />
      </Field>
      <RegionNote id={regionNoteId(prefix)} address={value} />
      {phone && (
        <Field label="Phone (optional)" className="co-c6">
          <input
            className="sh-input"
            type="tel"
            inputMode="tel"
            placeholder="416-555-0123"
            value={value.phone}
            onChange={set("phone")}
            autoComplete={ac("tel")}
          />
        </Field>
      )}
    </div>
  );
}

function Success({
  orderId,
  preorder,
  email,
  pickupInstructions = null,
  late = false,
  left,
  onBack,
  checkingItems = false,
  reloaded = false,
}: {
  orderId: number;
  preorder: boolean;
  email: string;
  pickupInstructions?: string | null;
  /** The payment check recorded an earlier payment of this page's whose answer never came back (./paymentSettled.ts). */
  late?: boolean;
  /**
   * The other lines still in the cart after a late one (only what that order bought left it): the ones another payment of this
   * tab is still being checked for, and the ones not paid yet (./unsureNews.ts leftInCart).
   */
  left?: { checking: number; unpaid: number };
  /** Going back to checkout from here, in the page (no reload): the page shows the cart again. */
  onBack?: () => void;
  /**
   * The late payment reached the shop after the order had been cancelled (./paymentSettled.ts checksItemsFirst): its items are checked
   * before it ships or is refunded, so neither packing nor a pickup is promised (the receipt email says the same). Once the server
   * answers for the order, its own afterCancel says so instead.
   */
  checkingItems?: boolean;
  /** The page was opened again after the purchase: only the server knows how the order stands now. */
  reloaded?: boolean;
}) {
  const checkingLeft = left?.checking ?? 0;
  const unpaidLeft = left?.unpaid ?? 0;
  // the checkout this page showed is gone: the keyboard starts on the heading that says what happened
  const heading = useRef<HTMLHeadingElement>(null);
  const lateId = useId(); // the focused heading is described by "Your earlier payment went through", so it is heard with it
  useEffect(() => {
    if (!reloaded) heading.current?.focus(); // (a page that was loaded is announced by the browser itself)
  }, [reloaded]);
  // the server knows a pickup order even when this browser no longer remembers it (another tab, a reload after the session ended)
  const confirmation = useOrderConfirmation(orderId, email, isOn("checkoutTruth"));
  const confirmed = confirmation.data;
  const pickupText = pickupInstructions ?? (confirmed?.pickup ? (confirmed.pickup.instructions ?? "") : null);
  // until the server says whether it ships or is picked up, promise neither (a pre-order always ships)
  // (a late one: until the server says, since the form may have changed while the payment was checked; so too a reloaded one)
  const deliveryUnknown = pickupText === null && !preorder && (confirmation.isLoading || ((late || reloaded) && !confirmed));
  // the server's words for the order, once it has answered: only it knows a pre-order from an order being packed after a reload
  const words = confirmed && confirmedWords(confirmed);
  const hasMovedOn = !!confirmed && movedOn(confirmed);
  const itemsChecked = confirmed?.afterCancel ?? checkingItems;
  const showInstructions = itemsChecked || confirmed?.stage === "ready_for_pickup"; // PickupConfirmation brings its own
  return (
    <div className="sh co">
      <header className="co-bar">
        <div className="co-bar__row">
          <a href="/" className="co-logo">
            <ShopLogo />
          </a>
        </div>
      </header>
      <div className="co-empty co-success">
        <img src={MASCOTS.thankYou} alt="Thank you!" />
        <span className="sh-eyebrow" style={{ color: "var(--teal)" }}>
          Order confirmed
        </span>
        <h1
          className="sh-display"
          ref={heading}
          tabIndex={reloaded ? undefined : -1}
          data-focus-start={reloaded ? undefined : ""}
          aria-describedby={late ? `${lateId}-late` : undefined}
        >
          Thank you! Order #{orderId}
        </h1>
        {late && (
          <p id={`${lateId}-late`}>
            {checkingLeft + unpaidLeft > 0 ? (
              <>
                <b>Your earlier payment went through,</b> so this order is paid.{" "}
                {checkingLeft > 0 && (
                  <>
                    We're still checking your payment for {checkingLeft === 1 ? "another item" : `${checkingLeft} other items`} in your
                    cart, so please don't pay again for {checkingLeft === 1 ? "it" : "them"} yet.{" "}
                  </>
                )}
                {unpaidLeft > 0 &&
                  (checkingLeft > 0
                    ? `${unpaidLeft === 1 ? "One more item is" : `${unpaidLeft} more items are`} in your cart and not paid yet. `
                    : `${unpaidLeft === 1 ? "Another item is" : `${unpaidLeft} other items are`} still in your cart and not paid yet. `)}
                <Link to="/checkout" onClick={onBack}>
                  Back to checkout
                </Link>
                .
              </>
            ) : (
              <>
                <b>Your earlier payment went through,</b> so there's nothing more to pay.
              </>
            )}
          </p>
        )}
        {words && hasMovedOn ? (
          <p>{words.next}</p>
        ) : itemsChecked ? (
          <p>
            {PAID_AFTER_CANCEL} We'll email <b>{email || "you"}</b> either way:{" "}
            {eitherWay(confirmed ? (confirmed.pickup ? "pickup" : "ship") : null)}
          </p>
        ) : pickupText !== null ? (
          <PickupConfirmation instructions={pickupText} email={email} />
        ) : words ? (
          <p>
            <b>{words.label}.</b> {words.next} Updates go to <b>{email}</b>.
          </p>
        ) : deliveryUnknown ? (
          <p>
            Your order is in. A confirmation is on its way to <b>{email || "your inbox"}</b>.
          </p>
        ) : (
          <p>
            {preorder
              ? "Your pre-order is reserved. We'll ship it as soon as it's released and email tracking to "
              : "We're packing it up now. Tracking will be emailed to "}
            <b>{email || "your inbox"}</b>.
          </p>
        )}
        {showInstructions && pickupText && <PickupInstructions text={pickupText} />}
        <p className="co-note">
          Follow it any time on <a href={`/order-status?order=${orderId}`}>Order status</a>. Questions? Email{" "}
          <a href={`mailto:${SUPPORT_EMAIL}?subject=Order%20%23${orderId}`}>{SUPPORT_EMAIL}</a> with your order number.
        </p>
        {isOn("checkoutTruth") && <OrderConfirmation orderId={orderId} email={email} />}
        <a href="/" className="sh-btn">
          Keep shopping
        </a>
      </div>
    </div>
  );
}

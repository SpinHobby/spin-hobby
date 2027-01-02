// Features that are on in some places and off in others. One line per feature, saying where it is on: "local" (npm run dev on your own
// computer), "staging" (spin-hobby-staging.netlify.app) or "production" (spinhobby.com). To turn a feature on or off somewhere, change its
// line here and deploy. No environment variables.

import { IS_STAGING } from "./staging";

export type Environment = "local" | "staging" | "production";

/** Where this copy of the site is running. */
export const ENVIRONMENT: Environment = import.meta.env.DEV ? "local" : IS_STAGING ? "staging" : "production";

const FEATURES = {
  /** "eBay store" links across the storefront: off on the live site until the eBay store is connected and kept in step with the shop. */
  ebayStore: { local: true, staging: true, production: false },
  /** "Christmas gift?" beside the delivery estimate (product page, cart, checkout's delivery options), December 1 to 24: whether an order
   *  arrives before Christmas or needs Express (HolidayNotice.tsx). On staging for testing, off on the live site until the owner says. */
  holidayNotice: { local: true, staging: true, production: false },
  /** /ui-kit: the shared building blocks (src/components) shown live, for whoever builds a new page. Not for shoppers. */
  uiKit: { local: true, staging: true, production: false },
  /** The product page's phone buy bar (price, stock line, Add to cart, fixed at the bottom) also shows while the page's own Add to cart
   *  is still below the first screen, not only once it has been scrolled past; the music player keeps clear of it. Off: the bar as on
   *  the live site today. On staging for testing, not on the live site until the owner has tried it on a real iPhone and Android phone. */
  stickyBuyBar: { local: true, staging: true, production: false },
  /** /account (a shopper's own page: orders, wishlist...) and the "Your Account" link in the account menu: still being built, so on
   *  staging for testing but not on the live site yet. */
  account: { local: true, staging: true, production: false },
  /** "Pick up in Calgary" at checkout (free, no shipping address, Alberta tax) and the gift note with its "leave prices off the packing
   *  slip" tick, on the checkout and its confirmation: waiting for the owner to set the pickup place and hours and to choose to offer it.
   *  The server refuses pickup unless its own switch is on too (LOCAL_PICKUP and LOCAL_PICKUP_INSTRUCTIONS). */
  localPickup: { local: true, staging: true, production: false },
  /** The talking shop assistant's chat button (answered by the shop's Gleamshelf computer, or with text while it is away): on staging for
   *  testing, not on the live site yet. The server has its own switch too (SHOP_ASSISTANT). */
  shopAssistant: { local: true, staging: true, production: false },
  /** Checkout's new words for shoppers: the US duties note near the total, the line under a discount code that costs the order its free
   *  shipping, and the order's status and details (items, money, address, delivery) on the confirmation page after paying. On
   *  everywhere: the owner turned it on for the live site on Dec 30, 2026.
   *  (The postal code and province check is a tax fix and is on everywhere, flag or not.) */
  checkoutTruth: { local: true, staging: true, production: true },
  /** Admin > Avatar: the shop's live avatar (Gleamshelf's Avatar mode: voice, OBS stage, AI assistant, product videos, the website's
   *  assistant). On staging for testing, not on the live site yet. */
  avatarStudio: { local: true, staging: true, production: false },
  /** The "New arrivals and sales by email" sign-up in the site footer, its /email/confirm page, and the email list's count and
   *  Export in Admin > Dashboard (the unsubscribe link is a page on the API, so it works with this off). Waits for the owner to approve the consent wording, set SHOP_MAILING_ADDRESS and turn
   *  on the server's EMAIL_SIGNUP switch on the live API. */
  emailSignup: { local: true, staging: true, production: false },
  /** /rewards (a customer's points, shared with the Spin Hobby apps) and the "Rewards" link in the account menu: on staging for testing,
   *  not on the live site yet. The server has its own switch too (Admin > Rewards), off until the owner turns it on. */
  rewards: { local: true, staging: true, production: false },
  /** Admin > Sales (scheduled sales: a percent off chosen products between two times): on staging for testing, off on the live
   *  site until the owner has tried it there. Prices only change while the server's SALE_EVENTS switch is on too. */
  saleEvents: { local: true, staging: true, production: false },
  /** Admin > Send news (owner only): writing an email to the confirmed email list, a test to the owner, then sending it. On staging for
   *  testing, off on the live site until the owner has tried it there. The server sends nothing unless its own EMAIL_BROADCASTS
   *  switch is on and SHOP_MAILING_ADDRESS is set. */
  emailBroadcasts: { local: true, staging: true, production: false },
  /** Afterpay (pay in 4 instalments) at checkout, through Square. Off everywhere (owner, 2026-11-14): checkout offers card, Apple Pay and
   *  Google Pay for now. Square also has to approve the shop for Afterpay before the button can appear. */
  afterpay: { local: false, staging: false, production: false },
  /** The owner's own message in the shop's top bar (text, link, start and end, optional countdown) in place of the free-shipping
   *  line, and its fields in Admin > Homepage > Page layout. Waits for the owner to try it on staging before the holiday sales. */
  announcement: { local: true, staging: true, production: false },
  /** The follow box on a product page: an email when a new pre-order opens for the product's series or maker, and, only while the server's
   *  FOLLOW_ARRIVALS switch is on too, when something new is in stock of its series, from its maker or with its character. On staging for
   *  testing, off on the live site for the first stable version (owner, 2026-11-19). The server keeps taking pre-order follows either way. */
  preorderFollow: { local: true, staging: true, production: false },
  /** A product's 3D model on its page ("3D", turn it round) and "See it on your shelf" (AR at its real size), for a product staff gave a
   *  model in its admin page: on staging for testing, not on the live site until the owner says. */
  product3d: { local: true, staging: true, production: false },
  /** Sending the Finds and Faces analytics events (face_pick, corner_view...) and which home page block a product was opened from
   *  (home_click_wall...; needs the server's 20261225090100 migration). An older server rejects a whole batch that holds a name it
   *  doesn't know, so this stays off on the live site until the owner turns it on after the server is released. */
  findsEvents: { local: true, staging: true, production: false },
  /** "In stock now from <series>" cards on a sold-out product's page, above "Ask us to find one": on staging for testing, not on the live
   *  site until the owner says. */
  soldSimilar: { local: true, staging: true, production: false },
  /** "Ask us to find one" under each piece on the sold pieces page (/sold), and the line about it in the page's intro: on staging for
   *  testing, not on the live site until the owner says. */
  soldPageAsk: { local: true, staging: true, production: false },
  /** "Our booth" on the sold pieces page (/sold): the booth photos the owner uploaded, between the intro and the first group. The photos
   *  are added in Admin > Homepage, whose card for them this flag shows too. Needs the server that has /booth-photos. On
   *  staging for testing, not on the live site until the owner says. */
  soldBoothPhotos: { local: true, staging: true, production: false },
  /** One trust line under the buy buttons on a product page (100% authentic, handling days, from Calgary), "Single piece" / "Several in
   *  stock" instead of a count, and no Canada-only wording near the buy area: on staging for testing, not on the live site until the owner says. */
  trustLine: { local: true, staging: true, production: false },
  /** "Reach free shipping" on a product page (below the buy area): add-on items that take the cart to free shipping, each with the cart's
   *  real new total. Only while the cart is not empty and below the free-shipping amount. On staging for testing, not on the live site
   *  until the owner says. */
  reachRow: { local: true, staging: true, production: false },
  /** After ADD TO CART the toast reads "On your shelf." with the real amount left to free shipping and a "View cart" button, stays 5
   *  seconds (paused while hovered or focused), and sits at the top on phones: on staging for testing, not on the live site until the owner says. */
  findsToast: { local: true, staging: true, production: false },
  /** Product cards in lists and rows offer small copies of a Square photo (480 and 800 px, 160 and 240 px for the home page's small wall tiles, through the image service) for the browser to
   *  choose from, instead of one 480 px copy; the original is the fallback if one fails. Not the product page. On staging for testing,
   *  not on the live site until the owner says. */
  smallPhotos: { local: true, staging: true, production: false },
  /** The home page's blocks below the first screen (the rows, the big product grid, the about and events panels) are laid out and drawn
   *  as the visitor scrolls near them, or one by one in the browser's idle moments once the page has loaded (content-visibility,
   *  LazyBlock.tsx); their words and links stay on the page for find, the keyboard, screen readers and search engines. On staging for
   *  testing, not on the live site until the owner has scrolled it on a real phone. */
  lazyRows: { local: true, staging: true, production: false },
  /** The two typefaces (M PLUS Rounded 1c, Plus Jakarta Sans) come from the shop's own copies in public/assets/fonts instead of Google
   *  Fonts: the same files in the same character ranges, so every character looks as before (scripts/font-loading.mjs writes the
   *  page's head when it is built). Just after the first paint the app asks for the first screen's files together and turns the font
   *  rules on once they have all arrived, so no font file competes with that paint and the page swaps to them in one layout, not one
   *  per file; a product page turns them on at once instead, so its title's files come as early as Google's did. Measured on a slow
   *  phone: the home page loses the layout shift Google's late stylesheet caused, has its fonts about 1.2 s sooner and is laid out
   *  again for them once instead of about six times; a product page's Japanese title has its fonts as early or earlier; blocking time
   *  is not lower (font layouts were under a seventh of it). On staging
   *  for testing, not on the live site until the owner has loaded the home page and a product page with a Japanese title on a real
   *  phone on staging. */
  fontLoading: { local: true, staging: true, production: false },
  /** "Under $35" row on the home page (items to buy under 35 CAD, shown with four or more) and its Page layout block: on staging for
   *  testing, not on the live site until the owner says. Needs the server that knows buyable=true. */
  under35: { local: true, staging: true, production: false },
  /** "Added this week" row on the home page (items to buy first added in the last 7 days, else 14; each marked "New"; shown with four or
   *  more) and its Page layout block: on staging for testing, not on the live site until the owner says. Needs the server that knows since. */
  freshRow: { local: true, staging: true, production: false },
  /** "<N> to buy today" on the home page, N counted by the server (shown only when the server sends it): on staging for testing, not on
   *  the live site until the owner says. */
  homeCounts: { local: true, staging: true, production: false },
  /** The home page's big product grid starts in a mixed order from the server (sort=variety: the buyable first, spread across series and
   *  categories) until the shopper picks a sort, filter, category or search, and its heading shows the live count when the server sends
   *  one: on staging for testing, not on the live site until the owner says. Needs the server that knows sort=variety. */
  mixedGrid: { local: true, staging: true, production: false },
  /** A few small animations that answer something the shopper just did: the item's photo flies to the cart button, the free-shipping
   *  bar fills (and the add toast shows it), cards press down and lift on keyboard focus. Never on their own, off for "reduce motion":
   *  on staging for testing, not on the live site until the owner says. */
  actionMotion: { local: true, staging: true, production: false },
  /** The shop's modern motion layer: calmer old motion, things that enter and leave gracefully (cart drawer, filters, dialogs, toast,
   *  menus, the phone buy bar), and a one-round banner that a finger can swipe. On phones the header and the buy bar are solid, not
   *  blurred, so scrolling stays smooth. The storefront root carries data-lively="on". Never on its own, off for "reduce
   *  motion": on staging for testing, not on the live site until the owner says. */
  livelyMotion: { local: true, staging: true, production: false },
  /** The Clover shop theme (logo green on warm paper, bright and dark): offered in Admin > Homepage > Theme and by ?theme=clover on
   *  staging for testing, not on the live site until the owner says. While off, a saved "clover" shows Classic. The server already
   *  accepts the id. */
  cloverTheme: { local: true, staging: true, production: false },
  /** "The wall" under the home page banner (24 small photos of items to buy, from the big grid's own first page, each opening its product,
   *  with "See them all"), and the big grid loading its next page by itself (at most twice) as "Show more" comes near. Only on the plain
   *  home page; needs mixedGrid. On staging for testing, not on the live site until the owner says. */
  varietyWall: { local: true, staging: true, production: false },
  /** The "For event organizers" page (/organizers) for convention exhibitor forms, and its link in the footer: the range by product type,
   *  where the shop has been, sold pieces, booth photos the owner uploaded. On staging for testing, not on the live site until the owner says. */
  organizerPage: { local: true, staging: true, production: false },
  /** "Which series?" under search results (a search for "miku" offers Hatsune Miku and Miku Nakano from The Quintessential Quintuplets),
   *  each choice narrowing the search to that series (/?q=miku&series=...), and "Only <series>" with a way back. Needs the server that
   *  sends seriesMatches. On staging for testing, not on the live site until the owner says. */
  searchSeries: { local: true, staging: true, production: false },
  /** Admin > Orders, the order drawer: the refund dialog (part of an order up to what is left, "put the items back on sale") and the
   *  Cancel order button (OrderMoneyActions). Off on the live site, which keeps the plain full-refund button, until the owner has tried it
   *  on staging and Square's restock adjustment has been checked against the Square sandbox. Staff-facing only. */
  orderRefundTools: { local: true, staging: true, production: false },
  /** "No duties or brokerage within Canada" under the four facts below the home page banner (TrustStrip). On staging for testing; waiting
   *  for the owner to approve the words for the live site. */
  noDutiesLine: { local: true, staging: true, production: false },
  /** Admin > Orders, the order drawer: "Buy label" (OrderLabel.tsx), which spends the shop's money at EasyPost, for the owner on orders
   *  within Canada. The server refuses unless its own switch is on too (SHIPPING_LABELS). Off on the live site until the owner has bought
   *  one with an EasyPost test key on staging and set the shop's return address. */
  shippingLabels: { local: true, staging: true, production: false },
  /** A product page's heading is the figure's character, line and version ("Rem, Relax Time, Flower Dress") under "Series · Maker", with
   *  the full name in the details below; a product without them keeps its full name (pageHeading in productName.ts). On staging for
   *  testing, not on the live site until the owner says. */
  productHeading: { local: true, staging: true, production: false },
  /** "Full photo" on a product page's picture, and the enlarged view it opens: the whole photo at its own shape without bars, swiped,
   *  pinched or double-tapped, and closed with a swipe down (Lightbox.tsx, FullPhoto.tsx). On staging for testing, not on the live site
   *  until the owner has tried pinch and swipe on a real phone. */
  fullPhoto: { local: true, staging: true, production: false },
  /** An item's condition and its box's: the two rows in a product page's details, the line under its photos when they show the actual sealed
   *  box, and the fields staff set them with (the product drawer and the draft card). What search engines are told uses a stored condition
   *  with or without this. On staging for testing, not on the live site until the owner approves the words (productConditions.ts). */
  productCondition: { local: true, staging: true, production: false },
  /** "Estimate shipping" in the cart drawer and on a product page: a postal code or ZIP gives the prices checkout would show for the same
   *  items (ShippingEstimate.tsx), asked for only on a press. On staging for testing, not on the live site until the owner approves the
   *  words, the US duties note's among them. */
  shippingEstimate: { local: true, staging: true, production: false },
  /** The home page banner shows what is for sale: a price on every product photo, and, while no ad is live, one hero ("One of each. When
   *  it's gone, it's gone." beside items in stock) in place of the three welcome ads; both footers say "merch", not figures first. On
   *  staging for testing, not on the live site until the owner confirms the sentence. */
  productsHero: { local: true, staging: true, production: false },
  /** The small "Sponsor of ..." badge in the shop's top bar, beside its message, and its fields in Admin > Homepage > Page layout. Shows
   *  nothing until the owner types a sponsorship the event has allowed. On staging for testing, not on the live site until the owner says. */
  sponsorBadge: { local: true, staging: true, production: false },
  /** "Shop by price" under the home page's series tiles (Under $30, $30 to $50, ...), each entry's address (/?price=30-50), and no product
   *  in two of the home page's rows: "Just arrived" only shows when "Added this week" does not (homeRows.ts). "Added this week" then stands
   *  just above the series tiles while the blocks are in the default order (homeSections in layout.ts). On staging for testing, not on the
   *  live site until the owner says. */
  priceEntries: { local: true, staging: true, production: false },
  /** The denser home page: the banner spans the page above the category panel while it is the first block in Page layout (HomeTop.tsx),
   *  "Added this week" is one or two full rows on a computer with a link to all new arrivals (Fresh.scss; needs freshRow), and the phone's
   *  Filters button reads "Categories and filters". On staging for testing, not on the live site until the owner has looked at six cards
   *  a row (Admin > Homepage > Page layout) and says so. */
  denseHome: { local: true, staging: true, production: false },
  /** The home page's events block as a band just above the product grid (EventsBand.tsx): how many events the shop has been at, the next
   *  one, and the owner's booth photos, with the card to upload them in Admin > Homepage. Waiting for the owner's booth photos and word. */
  eventsBand: { local: true, staging: true, production: false },
  /** Traffic test (src/lib/experiments.ts): half the browser tabs see products that have box art on the shop background instead, and the
   *  shopping steps are counted per version, shown in Admin > Dashboard while the flag is on. Needs the server's 20261225090200 migration;
   *  does nothing until a product shows its box art. Off on the live site until the owner chooses when to run it. */
  testBoxArt: { local: true, staging: true, production: false },
  /** Traffic test: for half the browser tabs the home page banner stays on its first ad until the shopper moves it. The other half see it
   *  move as "livelyMotion" says: once round and then at rest with that flag on, for ever with it off (the live site today), so do not
   *  change that flag during the test. Counted and shown like testBoxArt, with the same migration. Off on the live site until the owner
   *  chooses when to run it. */
  testBannerRotation: { local: true, staging: true, production: false },
  /** The phone header in two rows (logo and buttons, search): the section tabs sit under it and scroll away with the page, and the strip
   *  above it says four facts about the shop (ShopFacts.tsx) while the cart is empty and no announcement is live. On staging for testing,
   *  not on the live site until the owner has read the strip's words. */
  phoneHeader: { local: true, staging: true, production: false },
  /** An entry for each top-level category that has something to buy and no section page of its own (navTabs.ts), after the fixed ones in
   *  the header's tabs, the home page's "Shop by type" links and the footer, so a new product type appears without a code change; and the
   *  open category's tab is marked. Needs the server that sends each category's buyable count. On staging for testing, not on the live
   *  site until the owner has checked the names of the shop's top-level categories, which shoppers then read there. */
  categoryTabs: { local: true, staging: true, production: false },
  /** The Classic theme's phone buy bar and cart drawer let the page show through, blurred, like its header (storefront.scss); solid in a
   *  browser without the blur and for "reduce transparency". The storefront root carries data-glass="on". On staging for testing, not on
   *  the live site until the owner has scrolled a product page and an open cart on a low-cost Android phone. */
  classicGlass: { local: true, staging: true, production: false },
  /** The series on a small line above the short name on the small cards too (New pre-orders, Weekly ranking, Just arrived, Recently sold
   *  and back-in-stock alerts), as the main cards have it; nothing for a product without a series (SmallSeries in ProductCards.tsx). On
   *  staging for testing, not on the live site until the owner says. */
  smallCardSeries: { local: true, staging: true, production: false },
  /** The chips above the account page's Wishlist (All, Price drops, Low stock, Pre-order, Sold, each with its count). Only seen where
   *  the account page is on (flag "account"). On staging for testing, not on the live site until the owner says. */
  wishlistFilters: { local: true, staging: true, production: false },
  /** "Share" on the account page's Wishlist (a link to the items on it, to copy or email) and the page the link opens,
   *  /wishlist/shared. The link holds product ids only, nothing about the shopper. On staging for testing, not on the live site until
   *  the owner says. */
  wishlistShare: { local: true, staging: true, production: false },
  /** "Add a note" and "View note" on the account page's Wishlist: a shopper's own note on a product they saved, seen by nobody else.
   *  Needs the server that has /notes, with its own switch on too (WISHLIST_NOTES). On staging for testing, not on the live site until
   *  the owner says. */
  wishlistNotes: { local: true, staging: true, production: false },
  /** The contact form on /support: the topic buttons open it instead of the visitor's mail app, and "Email us" in the answers there, the
   *  order status page and products without a price lead to it. The server takes messages only while its own switch is on too
   *  (CONTACT_FORM). On staging for testing, not on the live site until the owner approves the words. */
  contactForm: { local: true, staging: true, production: false },
  /** The events staff confirm in Admin > Homepage > Events also show to shoppers (the Events page, the home page, About and the page for
   *  organizers, and the prebuilt pages), with the list in src/v3/events/data.ts as the history. Needs the server that has GET /events. On
   *  staging for testing, not on the live site until the owner has looked through the events in Admin. */
  eventsFromAdmin: { local: true, staging: true, production: false },
  /** A found item kept for the shopper who asked for it: "Keep one for" when staff answer a request (Admin > Requests), the emailed link that
   *  lets only that shopper buy it, and "Kept for you until" on its product page. Needs the server that has POST /cart/kept, with its own
   *  switch on too (ITEM_HOLDS). On staging for testing, not on the live site until the owner says. */
  foundItemHolds: { local: true, staging: true, production: false },
} satisfies Record<string, Record<Environment, boolean>>;

/** Whether a feature is on where this copy of the site is running. */
export const isOn = (feature: keyof typeof FEATURES): boolean => FEATURES[feature][ENVIRONMENT];

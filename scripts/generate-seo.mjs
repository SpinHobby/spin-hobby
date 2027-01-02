// Post-build step for search engines and link previews. Writes, into dist/:
//   - a static page per address shoppers can land on: the home page, each section (/figures), category (/category/…), series
//     (/series/…), product and help page. Each has its real <title>, description, canonical address, Open Graph tags and
//     structured data, and the page's text and links inside #root, so crawlers that don't run JavaScript (Bing, link unfurlers,
//     Google's first pass) read real content. React replaces that content when the app starts.
//   - app.html: the untouched app, served for every other address (see netlify.toml / public/_redirects).
//   - sitemap.xml, and google-shopping.xml (a product feed for Google Merchant Center's free listings).
//   - 404.html (a "not found" page that crawlers are told not to list) and, in _redirects, the rules that send unknown series and
//     category addresses to it and old or slug-less product addresses to the product's real address (see scripts/seo-rules.mjs).
// An item's condition (new, open box, used…) comes from src/seo/condition.js, for every output here.
// See src/v3/seo.ts and src/v3/storefront/landing.ts (the in-app equivalents; keep the copy and addresses in step).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { itemCondition } from "../src/seo/condition.js";
import { fillFreeShipping } from "../src/seo/freeShipping.js";
import { seriesText } from "../src/seo/seriesText.js";
import { shopDay } from "../src/shopTime.js";
import { SHOP_TRANSIT } from "../src/seo/shopTransit.js";
import { notFoundRules, withRules } from "./seo-rules.mjs";
import { featureOn, titleFonts } from "./font-loading.mjs";

const DIST = join(process.cwd(), "dist");
// Keep in step with DEFAULT_API in src/lib/api.ts.
const API_URL = (process.env.VITE_API_URL || "https://api.spinhobby.com").replace(/\/$/, "");
// Netlify's build of the live site: CONTEXT is "production" for a site's main branch (previews have other values), and the
// staging site, whose server sleeps, says it is staging.
const IS_LIVE_BUILD = process.env.CONTEXT === "production" && process.env.VITE_APP_ENV !== "staging";
const IS_STAGING = process.env.VITE_APP_ENV === "staging";
// Keep in sync with src/v3/seo.ts.
const SITE_URL = process.env.VITE_SITE_URL || (IS_STAGING ? "https://spin-hobby-staging.netlify.app" : "https://spinhobby.com");
const COPY = JSON.parse(await readFile(join(process.cwd(), "src/seo/sections.json"), "utf8"));
const LIST_LIMIT = 60; // sold-out products listed on a section / category / series page (every in-stock one is listed)
const SIMILAR = 8; // in-stock pieces suggested on a sold-out product's page
// Keep in step with SUPPORT_EMAIL in src/v3/links.ts.
const SUPPORT_EMAIL = process.env.VITE_SUPPORT_EMAIL || "info@spinhobby.com";
// The picture link previews show for pages that have no product of their own (the home page, help pages): the shop's logo.
const SHOP_IMAGE = `${SITE_URL}/logo512.png`;
const BUILT_AT = new Date().toISOString(); // when this build ran: the start of a sale price's effective dates in the feed

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Keep in sync with slugify() in src/v3/storefront/data.ts and the API's src/modules/catalog/slug.ts.
function slugify(name) {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}
// keep in sync with productPath in src/v3/storefront/data.ts (lower case: Netlify serves these pages from lower-case paths)
const productPath = (p) => {
  const slug = slugify(p.name);
  return `/product/${encodeURIComponent(p.id.toLowerCase())}${slug ? `/${slug}` : ""}`;
};
const seriesPath = (name) => `/series/${slugify(name)}`;

function normalizeStatus(status) {
  return status === "in" || status === "low" || status === "pre" || status === "out" ? status : "out";
}
const isSold = (p) => normalizeStatus(p.status) === "out";
const DOLLARS = new Intl.NumberFormat("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** An amount as readers see it, "$1,234.50" (as priceParts in src/v3/format.ts). Structured data and the product feed take a bare number. */
export const money = (cents) => `$${DOLLARS.format(cents / 100)}`;
const monthName = (iso) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-CA", { month: "long", year: "numeric", timeZone: "UTC" }) : "";
function statusText(p) {
  const s = normalizeStatus(p.status);
  if (s === "pre") return `Pre-order${p.releaseMonth ? `, releases ${monthName(p.releaseMonth)}` : ""}`;
  if (s === "out") return p.status === "closed" ? "Pre-order closed" : "Sold out";
  return s === "low" ? `Only ${p.stockCount ?? "a few"} left` : "In stock";
}

async function getJson(path, init) {
  const res = await fetch(`${API_URL}${path}`, init);
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.json();
}

/** Every visible product with its description and JAN code; an older API without /products/feed gets the plain list. */
async function fetchAllProducts() {
  try {
    return (await getJson("/products/feed")).items;
  } catch {
    const items = [];
    let cursor;
    for (;;) {
      const page = await getJson(`/products?${new URLSearchParams({ limit: "60", sort: "new", ...(cursor ? { cursor } : {}) })}`);
      items.push(...page.items);
      if (!page.cursor || page.items.length === 0) break;
      cursor = page.cursor;
    }
    return items;
  }
}

/** Every product of a list query, page by page (the API gives at most 60 at a time); stops at `max`. */
async function getAll(params, max = 2000) {
  const items = [];
  let cursor;
  for (;;) {
    const page = await getJson(`/products?${new URLSearchParams({ ...params, limit: "60", ...(cursor ? { cursor } : {}) })}`);
    items.push(...page.items);
    if (!page.cursor || page.items.length === 0 || items.length >= max) return items;
    cursor = page.cursor;
  }
}

// ---------------------------------------------------------------- the product page's main photo
// The page draws its first photo from script, so without help the browser only finds it once the code has run and the product has
// loaded. A preload in the head lets a phone fetch it at once, with the same choices the page will make (src/v3/photo.ts: resized(),
// PHOTO_WIDTHS, photoSources(); ProductPage.tsx Slide), so the page finds it already there. Keep these in step with photo.ts.
const SQUARE_PHOTOS = /^https:\/\/items-images-[a-z]+\.s3\.[a-z0-9-]+\.amazonaws\.com\//;
const PHOTO_WIDTHS = [480, 800, 1200, 1600, 2048, 2560, 3072, 4096];
const resizedPhoto = (url, width) =>
  SQUARE_PHOTOS.test(url) ? `/.netlify/images?url=${encodeURIComponent(url)}&w=${Math.round(width)}&fm=webp&q=78` : url;
/** How wide the main photo is on a phone (one column, inside the page's 20 px side margins: .sf-wrap), where the preload is used. */
const PHONE_PHOTO_WIDTH = "(100vw - 40px)";
/** Phones only (one column, up to 900 px wide): on wider screens the photo's width depends on the layout, and a guess that came out
 *  different from the page's own choice would fetch the photo twice. */
function mainPhotoPreload(p) {
  const url = p.images?.[0];
  if (!url) return "";
  const media = 'media="(max-width: 900px)"';
  if (!SQUARE_PHOTOS.test(url)) return `<link rel="preload" as="image" fetchpriority="high" ${media} href="${escapeHtml(url)}" />`;
  // as the page does before the photo has been looked at: the admin's zoom only (photo.ts frameScale without a fit)
  const scale = Math.max(1, p.frames?.[url]?.zoom ?? 1);
  const srcset = PHOTO_WIDTHS.map((w) => `${resizedPhoto(url, w)} ${w}w`).join(", ");
  const sizes = `calc(${PHONE_PHOTO_WIDTH} * ${Math.round(scale * 1000) / 1000})`;
  return `<link rel="preload" as="image" fetchpriority="high" ${media} imagesrcset="${escapeHtml(srcset)}" imagesizes="${sizes}" />`;
}

// ---------------------------------------------------------------- page building
// `image` is a product's photo (the page is a product); `shareImage` is the picture for any other page's link preview.
// `noindex` keeps a page out of search results (a thin page, the not-found page) while it still works for visitors.
function withPage(template, { title, description, path, image, shareImage, jsonLd, body, ogType, noindex, preload }) {
  const url = `${SITE_URL}${path}`;
  const ld = Array.isArray(jsonLd) ? jsonLd : jsonLd ? [jsonLd] : [];
  const preview = image ?? shareImage;
  const extra = [
    noindex ? `<meta name="robots" content="noindex" />` : "",
    path ? `<link rel="canonical" href="${url}" />` : "",
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    path ? `<meta property="og:url" content="${url}" />` : "",
    `<meta property="og:type" content="${ogType ?? (image ? "product" : "website")}" />`,
    `<meta property="og:locale" content="en_CA" />`,
    preview ? `<meta property="og:image" content="${escapeHtml(preview)}" />` : "",
    preload ?? "",
    // the shop's square logo suits the small card; a product photo the large one
    `<meta name="twitter:card" content="${preview && preview !== SHOP_IMAGE ? "summary_large_image" : "summary"}" />`,
    // marked with the page they describe, so the app takes them away once it writes its own or shows another page (src/v3/seo.ts)
    ...ld.map(
      (o) =>
        `<script type="application/ld+json" data-seo="jsonld-static" data-path="${escapeHtml(path)}">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`,
    ),
    body
      ? `<style>.seo-pre{max-width:1100px;margin:0 auto;padding:24px 16px 48px;font-family:"Plus Jakarta Sans",system-ui,sans-serif;color:var(--text,#1d2a53);line-height:1.55}.seo-pre a{color:var(--blue,#3557c5)}.seo-pre ul{padding-left:18px}.seo-pre li{margin:4px 0}.seo-pre nav{font-size:14px;margin:8px 0}</style>`
      : "",
  ]
    .filter(Boolean)
    .join("\n    ");
  let html = template
    .replace(/<title>.*?<\/title>/s, `<title>${escapeHtml(title)}</title>`)
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/s, `<meta name="description" content="${escapeHtml(description)}" />`)
    .replace("</head>", `  ${extra}\n  </head>`);
  if (body) html = html.replace('<div id="root"></div>', `<div id="root"><main class="seo-pre">${body}</main></div>`);
  return html;
}

const link = (path, text) => `<a href="${escapeHtml(path)}">${escapeHtml(text)}</a>`;
const crumbsHtml = (crumbs) =>
  `<nav aria-label="Breadcrumb">${[{ name: "Shop", path: "/" }, ...crumbs].map((c) => link(c.path, c.name)).join(" › ")}</nav>`;
/** The price a visitor reads. An item without an online price is stored as 0: the app says "Ask for price" for it. */
const priceText = (p) => (p.priceCents > 0 ? `${money(p.priceCents)} CAD` : "Ask for price");
const productList = (items) =>
  `<ul>${items
    .map((p) => {
      const condition = itemCondition(p);
      return `<li>${link(productPath(p), p.name)} — ${priceText(p)} · ${escapeHtml(statusText(p))}${condition.isNew ? "" : ` · ${escapeHtml(condition.label)}`}</li>`;
    })
    .join("")}</ul>`;
/** A hub's list: every product that can be bought (so each one has a link a crawler can follow), then a few sold ones. */
const hubList = (items) => [...items.filter((p) => !isSold(p)), ...items.filter(isSold).slice(0, LIST_LIMIT)];
/** The picture for a hub's link preview: its first product with a photo that can be bought (not a cut-out), else the logo. */
const hubImage = (items) => items.find((p) => !isSold(p) && p.images?.[0] && !p.cutouts?.includes(p.images[0]))?.images[0] ?? SHOP_IMAGE;
const sectionLinks = () => `<nav aria-label="Shop sections">${COPY.sections.map((s) => link(s.path, s.h1)).join(" · ")}</nav>`;

function breadcrumbJsonLd(crumbs) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [{ name: "Shop", path: "/" }, ...crumbs].map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: `${SITE_URL}${c.path}`,
    })),
  };
}

// The shop's shipping settings (from /checkout/config in main), for the shipping part of each product's structured data.
const SHIP = { freeShippingCents: 7500, standardCents: 899, handlingMin: 2, handlingMax: 3 };
/** Standard shipping for one item: free at the threshold (0: the shop offers no free shipping), the shop's rate below. */
const standardRate = (cents) =>
  SHIP.freeShippingCents > 0 && cents >= SHIP.freeShippingCents ? "0.00" : (SHIP.standardCents / 100).toFixed(2);

/** The product's barcode when it is a real GTIN (JAN/EAN-13, UPC-12, EAN-8 or GTIN-14 with a correct check digit), else null. */
function validGtin(code) {
  const digits = String(code ?? "").replace(/[\s-]/g, "");
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(digits) || /^0+$/.test(digits)) return null;
  const body = digits.slice(0, -1);
  const sum = [...body].reverse().reduce((total, d, i) => total + Number(d) * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1)) ? digits : null;
}

// Product lines whose maker is certain, for products where the admin has no maker yet. Only lines made by one company.
const LINE_MAKERS = [
  [/\bnendoroid\b/i, "Good Smile Company"],
  [/\bpop up parade\b/i, "Good Smile Company"],
  [/\bfigma\b/i, "Max Factory"],
  [/\bq ?posket\b/i, "Banpresto"],
  [/\bichiban kuji\b/i, "Bandai Spirits"],
  [/\bgunpla\b|\bgundam (hg|mg|rg|pg)\b/i, "Bandai Spirits"],
];
// Makers often written in a product's name; matched as whole words only.
const MAKERS = [
  "Good Smile Company",
  "Max Factory",
  "Banpresto",
  "Bandai Spirits",
  "Bandai",
  "Sega",
  "Taito",
  "FuRyu",
  "Kotobukiya",
  "MegaHouse",
  "Aniplex",
  "Kadokawa",
  "Medicos",
  "Union Creative",
  "Phat Company",
  "Tamashii Nations",
];
/** The maker for Google: the one entered in the admin, else the product line's maker, else a maker named in the product's name. */
function brandOf(p) {
  if (p.manufacturer?.trim()) return p.manufacturer.trim();
  const text = `${p.productLine ?? ""} ${p.name ?? ""}`;
  for (const [pattern, maker] of LINE_MAKERS) if (pattern.test(text)) return maker;
  return MAKERS.find((m) => new RegExp(`\\b${m.replace(/ /g, "\\s+")}\\b`, "i").test(p.name ?? "")) ?? null;
}

// Google's product categories (https://www.google.com/basepages/producttype/taxonomy.en-US.txt; every name below is checked
// against it), by words in the shop's category or the product's type and name. Google accepts the category's full name as well
// as its number. The first match wins, so the specific kinds of goods come before figures: an Ichiban Kuji towel or keychain is
// a towel or a keychain, and "kuji" or "prize" alone says how it was sold, not what it is. Nothing matched sends no category,
// and Google picks one itself.
const GOOGLE_CATEGORIES = [
  [/plush|pulsh|stuffed/i, "Toys & Games > Toys > Stuffed Animals"],
  [/play ?mat|sleeves?\b|deck ?(box|case)|card game/i, "Toys & Games > Games > Card Games"],
  [
    /trading card|\btcg\b|weiss|union arena|booster/i,
    "Arts & Entertainment > Hobbies & Creative Arts > Collectibles > Collectible Trading Cards",
  ],
  [/key ?chain/i, "Apparel & Accessories > Handbag & Wallet Accessories > Keychains"],
  [/poster|tapestr|picture|wall scroll/i, "Home & Garden > Decor > Artwork > Posters, Prints, & Visual Artwork"],
  [/t-shirt|apparel|hoodie|shirt/i, "Apparel & Accessories > Clothing > Shirts & Tops"],
  [/towel|towle/i, "Home & Garden > Linens & Bedding > Towels"],
  [/blanket/i, "Home & Garden > Linens & Bedding > Bedding > Blankets"],
  [/\bcup\b|\bmug\b|\bglass\b|tumbler/i, "Home & Garden > Kitchen & Dining > Tableware > Drinkware"],
  [/acrylic|(?<!\bno\s)\bstand(ee)?\b/i, "Home & Garden > Decor"],
  [/manga|art ?book|\bbook\b|novel/i, "Media > Books"],
  [/blu-?ray|dvd/i, "Media > DVDs & Videos"],
  [/\bmusic\b|\bcd\b|vinyl/i, "Media > Music & Sound Recordings"],
  [/figure|figma|nendoroid|statue|figurine|pop up parade/i, "Toys & Games > Toys > Dolls, Playsets & Toy Figures > Action & Toy Figures"],
];
function googleCategoryOf(p) {
  const text = `${p.categoryPath ?? ""} ${p.category ?? ""} ${p.productType ?? ""} ${p.name ?? ""}`;
  return GOOGLE_CATEGORIES.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

// Keep in sync with productJsonLd(), shippingJsonLd() and RETURN_POLICY in src/v3/storefront/ProductPage.tsx. Exported for
// scripts/seo-pages.test.mjs.
export function productJsonLd(p) {
  const s = normalizeStatus(p.status);
  const gtin = validGtin(p.janCode);
  const brand = brandOf(p);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    image: p.images,
    ...(p.description ? { description: p.description } : {}),
    sku: p.id,
    ...(gtin ? { gtin } : {}),
    ...(brand ? { brand: { "@type": "Brand", name: brand } } : {}),
    ...(p.category ? { category: p.category } : {}),
    // no online price (stored as 0, "Ask for price"): nothing is offered at a price
    ...(p.priceCents > 0
      ? {
          offers: {
            "@type": "Offer",
            priceCurrency: p.currency,
            price: (p.priceCents / 100).toFixed(2),
            // a scheduled sale's price (Admin > Sales) says when it stops, so a page built during the sale doesn't promise it after
            ...(p.saleEndsAt ? { priceValidUntil: p.saleEndsAt.slice(0, 10) } : {}),
            availability:
              s === "out" ? "https://schema.org/OutOfStock" : s === "pre" ? "https://schema.org/PreOrder" : "https://schema.org/InStock",
            itemCondition: itemCondition(p).schema,
            url: `${SITE_URL}${productPath(p)}`,
            seller: { "@type": "Organization", name: "Spin Hobby" },
            shippingDetails: {
              "@type": "OfferShippingDetails",
              shippingRate: {
                "@type": "MonetaryAmount",
                value: standardRate(p.priceCents),
                currency: "CAD",
              },
              shippingDestination: ["CA", "US"].map((addressCountry) => ({ "@type": "DefinedRegion", addressCountry })),
              deliveryTime: {
                "@type": "ShippingDeliveryTime",
                handlingTime: days(SHIP.handlingMin, SHIP.handlingMax),
                transitTime: days(SHOP_TRANSIT.standard.min, SHOP_TRANSIT.standard.max),
              },
            },
            hasMerchantReturnPolicy: {
              "@type": "MerchantReturnPolicy",
              applicableCountry: ["CA", "US"],
              returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
              merchantReturnLink: `${SITE_URL}/support#returns`,
            },
          },
        }
      : {}),
  };
}

const days = (minValue, maxValue) => ({ "@type": "QuantitativeValue", minValue, maxValue, unitCode: "DAY" });

// The fallback for products without a description. A piece that is not new never gets the "officially licensed" new-stock line.
function productDescription(p) {
  if (p.description) return p.description.replace(/\s+/g, " ").slice(0, 160);
  const condition = itemCondition(p);
  if (!condition.isNew)
    return `${p.name}${p.series ? ` (${p.series})` : ""} at Spin Hobby: ${condition.label.toLowerCase()}, not new. The photos show its condition. Ships across Canada & the US.`;
  return `Buy ${p.name}${p.series ? ` (${p.series})` : ""} at Spin Hobby: authentic, officially licensed anime merch, shipped across Canada & the US.`;
}

// A page is written as a file (dist/support.html), never as a folder (dist/support/index.html): Netlify serves /support from support.html as it is,
// but answers /support with a redirect to the folder, /support/, lowercased on the way, which broke every product link (Square's ids are upper case).
async function writePage(path, html) {
  const file = join(DIST, path === "/" ? "index.html" : `${path}.html`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, html, "utf8");
}

// ---------------------------------------------------------------- Google Merchant Center feed
// Google requires a photo and a price above zero: a product without both is left out of the feed (it keeps its page).
const feedable = (p) => p.images?.length > 0 && p.priceCents > 0;
function merchantFeed(products) {
  const x = escapeHtml;
  const items = products.filter(feedable).map((p) => {
    const s = normalizeStatus(p.status);
    const availability = s === "pre" ? "preorder" : s === "out" ? "out_of_stock" : "in_stock";
    const onSale = p.compareAtCents && p.compareAtCents > p.priceCents;
    const gtin = validGtin(p.janCode);
    const brand = brandOf(p);
    const googleCategory = googleCategoryOf(p);
    // the same rate the product page's structured data states: standard shipping, free at the threshold
    const shipping = standardRate(p.priceCents);
    return [
      "<item>",
      `<g:id>${x(p.id)}</g:id>`,
      `<g:title>${x(p.name.slice(0, 150))}</g:title>`,
      `<g:description>${x((p.description || productDescription(p)).slice(0, 5000))}</g:description>`,
      `<g:link>${SITE_URL}${productPath(p)}</g:link>`,
      `<g:image_link>${x(p.images[0])}</g:image_link>`,
      ...p.images.slice(1, 11).map((src) => `<g:additional_image_link>${x(src)}</g:additional_image_link>`),
      `<g:availability>${availability}</g:availability>`,
      s === "pre" && p.releaseMonth ? `<g:availability_date>${p.releaseMonth.slice(0, 10)}T00:00:00-05:00</g:availability_date>` : "",
      `<g:price>${((onSale ? p.compareAtCents : p.priceCents) / 100).toFixed(2)} CAD</g:price>`,
      onSale ? `<g:sale_price>${(p.priceCents / 100).toFixed(2)} CAD</g:sale_price>` : "",
      // a scheduled sale (Admin > Sales) ends by itself: Google stops showing the sale price then, even before the next build
      onSale && p.saleEndsAt ? `<g:sale_price_effective_date>${BUILT_AT}/${x(p.saleEndsAt)}</g:sale_price_effective_date>` : "",
      `<g:condition>${itemCondition(p).condition}</g:condition>`,
      brand ? `<g:brand>${x(brand.slice(0, 70))}</g:brand>` : "",
      // no GTIN (and no maker part number in the catalogue): Google is told the product has no identifier, rather than guessing
      gtin ? `<g:gtin>${gtin}</g:gtin>` : "<g:identifier_exists>no</g:identifier_exists>",
      googleCategory ? `<g:google_product_category>${x(googleCategory)}</g:google_product_category>` : "",
      ...["CA", "US"].map(
        (country) =>
          `<g:shipping><g:country>${country}</g:country><g:service>Standard</g:service><g:price>${shipping} CAD</g:price></g:shipping>`,
      ),
      p.categoryPath || p.category ? `<g:product_type>${x((p.categoryPath || p.category).replace(/ › /g, " > "))}</g:product_type>` : "",
      p.series ? `<g:custom_label_0>${x(p.series.slice(0, 100))}</g:custom_label_0>` : "",
      "</item>",
    ]
      .filter(Boolean)
      .join("");
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>Spin Hobby</title><link>${SITE_URL}</link><description>Authentic anime merch from Spin Hobby, Canada</description>\n${items.join("\n")}\n</channel></rss>\n`;
}

// ---------------------------------------------------------------- main
async function main() {
  // The untouched app: index.html as Vite wrote it, or app.html when this step already ran on this dist/ (it has since made
  // index.html the home page), so running it twice gives the same pages.
  const template = await readFile(join(DIST, "app.html"), "utf8").catch(() => readFile(join(DIST, "index.html"), "utf8"));
  // every address without a page of its own gets the plain app (Netlify falls back to it); index.html becomes the home page
  await writeFile(join(DIST, "app.html"), template, "utf8");

  let products = [];
  let categories = [];
  let freeShippingCents = 7500;
  try {
    products = await fetchAllProducts();
  } catch (error) {
    // The live site must not go out built against an API address that doesn't answer: every page would fail for every shopper,
    // and the sitemap would lose every product. Failing here stops the build, and Netlify keeps showing the last good one.
    if (IS_LIVE_BUILD)
      throw new Error(`The API at ${API_URL} did not answer (${error.message}). Not publishing the live site against it.`, {
        cause: error,
      });
    console.warn(`[generate-seo] Could not fetch products (${error.message}); skipping product, category and series pages.`);
  }
  try {
    categories = (await getJson("/homepage")).categories ?? [];
  } catch {
    /* no category pages */
  }
  try {
    const config = await getJson("/checkout/config");
    freeShippingCents = config.freeShippingThresholdCents ?? freeShippingCents;
    Object.assign(SHIP, {
      freeShippingCents,
      standardCents: config.shippingStandardCents ?? SHIP.standardCents,
      handlingMin: config.handlingDaysMin ?? SHIP.handlingMin,
      handlingMax: config.handlingDaysMax ?? SHIP.handlingMax,
    });
  } catch {
    /* default */
  }
  // 0: the shop offers no free shipping, so no page may promise it
  const freeShipping = freeShippingCents > 0 ? money(freeShippingCents).replace(/\.00$/, "") : null;
  const fill = (text) => fillFreeShipping(text, freeShipping);

  if (IS_STAGING) {
    await writeFile(join(DIST, "robots.txt"), "User-agent: *\nDisallow: /\n", "utf8");
    // and a header on every response: robots.txt only asks crawlers not to read the pages, and a page linked from elsewhere can still be
    // listed by its address. "noindex" in the response says never to list it, whatever kind of file it is (pages, the sitemap, pictures).
    await writeFile(join(DIST, "_headers"), "/*\n  X-Robots-Tag: noindex, nofollow\n", "utf8");
  }

  const tracked = fill("Ships with tracking across Canada and the US; free shipping over {freeShipping}.");

  const urls = []; // for the sitemap
  const sell = (list) => [
    ...list.filter((p) => normalizeStatus(p.status) !== "out"),
    ...list.filter((p) => normalizeStatus(p.status) === "out"),
  ];

  // categories: full paths, addresses, and which ones are twins of a section (they point search engines at the section)
  const byId = new Map(categories.map((c) => [c.id, c]));
  const pathOf = (id) => {
    const names = [];
    for (let at = byId.get(id), g = 0; at && g < 50; at = byId.get(at.parentId), g++) names.unshift(at);
    return names;
  };
  const categoryPathOf = (id) =>
    `/category/${slugify(
      pathOf(id)
        .map((c) => c.name)
        .join(" "),
    )}`;
  const sectionTwin = (c) => (!c.parentId ? COPY.sections.find((s) => s.path === `/${slugify(c.name)}`)?.path : undefined);

  // ---- home
  const home = COPY.home;
  const seriesCounts = new Map();
  for (const p of products) if (p.series) seriesCounts.set(p.series, (seriesCounts.get(p.series) ?? 0) + 1);
  const topSeries = [...seriesCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([name]) => name);
  await writePage(
    "/",
    withPage(template, {
      title: home.title,
      description: fill(home.description),
      path: "/",
      shareImage: SHOP_IMAGE,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "Spin Hobby",
          alternateName: ["Spin Hobby Canada", "spinhobby.com"],
          url: `${SITE_URL}/`,
        },
      ],
      body:
        // where the shop is, as the app's home page says it ("Based in Calgary, Alberta", linking to /about): the city only
        `<h1>${escapeHtml(home.h1)}</h1><p>${escapeHtml(home.intro)}</p><p>Based in Calgary, Alberta, since 2022. ${link("/about", "About us")} · ${link("/events", "Meet us at events")}</p>${sectionLinks()}` +
        (topSeries.length
          ? `<h2>Popular series</h2><nav aria-label="Series">${topSeries.map((n) => link(seriesPath(n), n)).join(" · ")}</nav>`
          : "") +
        (products.length ? `<h2>New in the shop</h2>${productList(sell(products).slice(0, 24))}` : ""),
    }),
  );
  urls.push({ path: "/" });

  // ---- sections (/figures …): the server decides what belongs in each
  const GROUP = {
    Figures: "figures",
    Plushies: "plushies",
    "Trading Cards": "cards",
    Goods: "goods",
    "Books & Media": "media",
    "New Arrivals": "new",
    "Pre-Orders": "preorders",
    Sale: "sale",
  };
  for (const s of COPY.sections) {
    let items = [];
    try {
      items = await getAll({ group: GROUP[s.nav], sort: "featured" });
    } catch {
      /* list stays empty */
    }
    await writePage(
      s.path,
      withPage(template, {
        title: s.title,
        description: fill(s.description),
        path: s.path,
        shareImage: hubImage(items),
        jsonLd: breadcrumbJsonLd([{ name: s.h1, path: s.path }]),
        body: `${crumbsHtml([{ name: s.h1, path: s.path }])}<h1>${escapeHtml(s.h1)}</h1><p>${escapeHtml(fill(s.intro))}</p>${items.length ? productList(hubList(sell(items))) : "<p>New stock is added every week.</p>"}${sectionLinks()}`,
      }),
    );
    urls.push({ path: s.path });
  }

  // ---- categories with something in them
  for (const c of categories) {
    let items;
    try {
      items = await getAll({ categoryId: c.id, sort: "featured" });
    } catch {
      continue;
    }
    if (!items.length) continue;
    const trail = pathOf(c.id).map((n) => ({ name: n.name, path: categoryPathOf(n.id) }));
    const path = categoryPathOf(c.id);
    const twin = sectionTwin(c);
    const name = c.name;
    const written = COPY.categories.find((w) => w.path === path);
    const intro = written
      ? fill(written.intro)
      : `Authentic, officially licensed ${name.toLowerCase()} from your favourite anime and games, priced in Canadian dollars and shipped with tracking across Canada and the US.`;
    await writePage(
      path,
      withPage(template, {
        title: written?.title ?? `${name} | Authentic Anime ${name} in Canada | Spin Hobby`,
        description: written
          ? fill(written.description)
          : `Shop authentic, officially licensed anime ${name.toLowerCase()} at Spin Hobby, a Canadian anime shop. ${fill("Shipped across Canada & the US, free shipping over {freeShipping}.")}`,
        path: twin ?? path,
        shareImage: hubImage(items),
        jsonLd: breadcrumbJsonLd(trail),
        body: `${crumbsHtml(trail)}<h1>${escapeHtml(name)}</h1><p>${escapeHtml(intro)}</p>${productList(hubList(sell(items)))}${sectionLinks()}`,
      }),
    );
    if (!twin) urls.push({ path });
  }

  // ---- series. One with at least two products is a page of its own in the sitemap. One with a single product gets a page too, so its
  // address answers (unknown /series/ addresses are "not found", see scripts/seo-rules.mjs), but search engines are asked not to list it: a
  // single item makes a thin page, and its product page covers it.
  const bySeries = new Map();
  for (const p of products)
    if (p.series) (bySeries.get(slugify(p.series)) ?? bySeries.set(slugify(p.series), []).get(slugify(p.series))).push(p);
  for (const [slug, items] of bySeries) {
    if (!slug) continue;
    const name = items[0].series;
    // an API without seriesJapanese sends none: the page is then in English only
    const { fullName, title, description } = seriesText(name, items[0].seriesJapanese, freeShipping);
    const path = `/series/${slug}`;
    const crumbs = [{ name: `${name} merch`, path }];
    const thin = items.length < 2;
    await writePage(
      path,
      withPage(template, {
        title,
        description,
        path,
        noindex: thin,
        shareImage: hubImage(items),
        jsonLd: breadcrumbJsonLd(crumbs),
        body: `${crumbsHtml(crumbs)}<h1>${escapeHtml(name)} merch</h1><p>Official ${escapeHtml(fullName)} merchandise, authentic and officially licensed, priced in Canadian dollars and shipped across Canada and the US.</p>${productList(hubList(sell(items)))}${sectionLinks()}`,
      }),
    );
    if (thin) continue;
    urls.push({
      path,
      lastmod: items
        .map((p) => p.updatedAt ?? p.createdAt)
        .filter(Boolean)
        .sort()
        .pop(),
    });
  }

  // ---- products
  const forSale = sell(products).filter((p) => !isSold(p));
  /**
   * For a sold-out product: up to SIMILAR pieces that can be bought now, nearest first: the same series, the same shop category, the
   * same product type, then whatever is newest. Most stock is one of a kind, so without these a sold page is a dead end.
   */
  const similarInStock = (p) => {
    const same = (key) => (x) => p[key] && x[key] === p[key];
    const picked = [];
    for (const match of [same("series"), same("categoryId"), same("category"), same("productType"), () => true]) {
      for (const x of forSale) if (picked.length < SIMILAR && x.id !== p.id && match(x) && !picked.includes(x)) picked.push(x);
      if (picked.length >= SIMILAR) break;
    }
    return picked;
  };
  for (const p of products) {
    const trail =
      p.categoryId && byId.has(p.categoryId) ? pathOf(p.categoryId).map((n) => ({ name: n.name, path: categoryPathOf(n.id) })) : [];
    const crumbs = [...trail, { name: p.name, path: productPath(p) }];
    const sold = isSold(p);
    const sameSeries = p.series && !sold ? (bySeries.get(slugify(p.series)) ?? []).filter((x) => x.id !== p.id).slice(0, 8) : [];
    const similar = sold ? similarInStock(p) : [];
    const condition = itemCondition(p);
    const body = [
      crumbsHtml(crumbs),
      `<h1>${escapeHtml(p.name)}</h1>`,
      `<p><strong>${priceText(p)}</strong>${p.priceCents > 0 && p.compareAtCents > p.priceCents ? ` (was ${money(p.compareAtCents)})` : ""} · ${escapeHtml(statusText(p))}</p>`,
      p.series
        ? `<p>Series: ${(bySeries.get(slugify(p.series)) ?? []).length >= 2 ? link(seriesPath(p.series), p.series) : escapeHtml(p.series)}</p>`
        : "",
      p.description ? `<p>${escapeHtml(p.description)}</p>` : `<p>${escapeHtml(productDescription(p))}</p>`,
      condition.isNew
        ? `<p>Authentic and officially licensed. ${tracked}</p>`
        : `<p><strong>Condition: ${escapeHtml(condition.label)}.</strong> This piece is not new: the photos and description show its condition. ${tracked}</p>`,
      sameSeries.length ? `<h2>More ${escapeHtml(p.series)}</h2>${productList(sameSeries)}` : "",
      sold
        ? `<p>This piece has sold. Choose Notify me to hear if it comes back; most of our stock is one of a kind, so here is what is in stock now. See ${link("/new-arrivals", "everything in stock")} or ${link("/events", "where to meet us next")}.</p>` +
          (similar.length ? `<h2>Similar pieces in stock</h2>${productList(similar)}` : "")
        : "",
      sectionLinks(),
    ].join("");
    await writePage(
      productPath(p),
      // flag "fontLoading": a title with Japanese has the font rules on from the start (scripts/font-loading.mjs)
      withPage(titleFonts(template, p.name), {
        title: `${p.name} | Spin Hobby Canada`,
        description: productDescription(p),
        path: productPath(p),
        // a transparent cut-out is shown on white or black by link previews: they get it on the shop background instead
        image: p.images[0]
          ? p.cutouts?.includes(p.images[0])
            ? `${API_URL}/product-photos/on-background?src=${encodeURIComponent(p.images[0])}`
            : p.images[0]
          : null,
        jsonLd: [productJsonLd(p), breadcrumbJsonLd(crumbs)],
        body,
        preload: mainPhotoPreload(p),
      }),
    );
    urls.push({ path: productPath(p), lastmod: p.updatedAt ?? p.createdAt ?? undefined });
  }

  // ---- help pages: their text, so a crawler reads what a visitor does (keep in step with the pages named on each)
  let glossary = [];
  try {
    glossary = (await getJson("/glossary")).terms ?? [];
  } catch {
    /* the page keeps its title and introduction */
  }
  let shippingConfig = null;
  try {
    shippingConfig = await getJson("/checkout/config");
  } catch {
    /* the general sentence below */
  }
  // flag "organizerPage": while it is off for this build (`vite build`, just before this step) the app has no such page either
  const organizerPage = await featureOn("organizerPage", { command: "build", mode: "production" });
  const staticPages = [
    {
      path: "/events",
      title: "Anime Convention Events in Canada | Spin Hobby",
      description: "Find Spin Hobby at anime conventions and community events across Canada: dates, venues and links.",
      body: await eventsBody(),
    },
    {
      path: "/about",
      title: "About us | Spin Hobby",
      description:
        "Spin Hobby is a Canadian shop for authentic, officially licensed anime figures, plushies and goods, based in Calgary, since 2022.",
      body: await aboutBody(fill(COPY.home.intro), freeShipping),
    },
    {
      path: "/sold",
      title: "Sold Pieces: Hololive Goods, Plushies, Keychains and Figures | Spin Hobby",
      description:
        "Pieces that found a home: Hololive goods, plushies, keychains, acrylic stands, tapestries and figures sold at our convention tables and online.",
      body: soldBody(products),
    },
    ...(organizerPage
      ? [
          {
            path: "/organizers",
            title: "For event organizers | Spin Hobby",
            description:
              "Spin Hobby is a Calgary shop for authentic, officially licensed anime goods. See our range by product type, the events we have attended and how to reach us.",
            body: organizersBody(),
          },
        ]
      : []),
    {
      path: "/support",
      title: "Help & Support | Spin Hobby",
      description: "Contact Spin Hobby and find answers on shipping, pre-orders, order status, returns and restock alerts.",
      body: supportBody(shippingConfig),
    },
    {
      path: "/glossary",
      title: "Collector's glossary | Spin Hobby",
      description: "What the words on Spin Hobby's product pages mean: prize figures, scale figures, blind boxes, kuji and more.",
      body: glossaryBody(glossary),
    },
    {
      path: "/legal/terms",
      title: "Terms of Service | Spin Hobby",
      description: "Spin Hobby's terms of service: shipping, pre-orders, payments and more.",
    },
    {
      path: "/legal/privacy",
      title: "Privacy Policy | Spin Hobby",
      description: "Spin Hobby's privacy policy: what we collect and how we use it.",
    },
  ];
  for (const page of staticPages) {
    await writePage(page.path, withPage(template, { ...page, shareImage: SHOP_IMAGE }));
    urls.push({ path: page.path });
  }

  // ---- not found: a page for addresses that have none, and the rules that send them to it (see scripts/seo-rules.mjs)
  await writeFile(join(DIST, "404.html"), notFoundPage(template), "utf8");
  const rules = notFoundRules(products, categories, productPath);
  await writeRules(rules);

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${SITE_URL}${u.path}</loc>${u.lastmod ? `<lastmod>${u.lastmod.slice(0, 10)}</lastmod>` : ""}</url>`)
    .join("\n")}\n</urlset>\n`;
  await writeFile(join(DIST, "sitemap.xml"), sitemap, "utf8");
  await writeFile(join(DIST, "google-shopping.xml"), merchantFeed(products), "utf8");

  const feedCount = products.filter(feedable).length;
  const used = products.filter((p) => !itemCondition(p).isNew).length;
  console.log(
    `[generate-seo] ${urls.length} pages in sitemap.xml (${products.length} products, ${bySeries.size} series, ${categories.length} categories); google-shopping.xml has ${feedCount} products (${products.length - feedCount} left out: no photo or no price; ${used} not new); ${rules.length} address rules${IS_STAGING ? " [staging: robots.txt disallows all]" : ""}.`,
  );
}

// ---------------------------------------------------------------- help pages' text
let adminEvents;
/** The events staff confirmed in Admin, while this build's flag "eventsFromAdmin" is on (see src/v3/events/useEvents.ts); asked for once.
 *  None when the flag is off or the API can't be asked: the build goes on with the list in the code. */
function eventsFromAdmin(eventsFromApi) {
  adminEvents ??= (async () => {
    try {
      if (!(await featureOn("eventsFromAdmin", { command: "build", mode: "production" }))) return [];
      return eventsFromApi(await getJson("/events", { signal: AbortSignal.timeout(20_000) }));
    } catch (error) {
      console.warn(`[generate-seo] Could not ask the API for the events (${error.message}); the pages get the list in the code.`);
      return [];
    }
  })();
  return adminEvents;
}

/** /events: from the list the app shows (src/v3/events/data.ts, through Node's TypeScript support); empty if it can't be read. */
async function eventsBody() {
  let EVENTS = [];
  let dates;
  try {
    const list = await import(pathToFileURL(join(process.cwd(), "src/v3/events/data.ts")).href);
    EVENTS = list.mergeEvents(list.EVENTS, await eventsFromAdmin(list.eventsFromApi));
    dates = await import(pathToFileURL(join(process.cwd(), "src/v3/events/dates.ts")).href);
  } catch (error) {
    console.warn(`[generate-seo] Could not read the events list (${error.message}); /events gets its introduction only.`);
  }
  // keep in step with src/v3/events/Events.tsx
  const intro =
    "<h1>Meet us at the booth</h1><p>We bring the shop to anime conventions and festivals across Western Canada. Come and see everything in person.</p>";
  if (!dates || !EVENTS.length) return intro;
  const row = (e) =>
    `<li><strong>${escapeHtml(e.name)}</strong> — ${escapeHtml(dates.eventDateLabel(e.start, e.end))}${dates.eventPlace(e) ? ` · ${escapeHtml(dates.eventPlace(e))}` : ""}</li>`;
  // the build's own date in Calgary: an event is "past" once its last day is over there
  const today = shopDay();
  const upcoming = EVENTS.filter((e) => !dates.isPastEvent(e, today));
  const past = EVENTS.filter((e) => dates.isPastEvent(e, today)).reverse();
  return [
    intro,
    "<h2>Coming up</h2>",
    upcoming.length
      ? `<ul>${upcoming.map(row).join("")}</ul>`
      : "<p>No upcoming events are scheduled right now. New dates are announced on our Discord and Instagram.</p>",
    past.length ? `<h2>Where we have been</h2><ul>${past.map(row).join("")}</ul>` : "",
    `<p>Can't make it to an event? ${link("/new-arrivals", "Everything we bring is in the shop")}.</p>`,
  ].join("");
}

/** /about: keep in step with src/v3/about/About.tsx. */
async function aboutBody(homeIntro, freeShipping) {
  const events = await eventsBody();
  return [
    "<h1>Anime merch from fans, for fans, since 2022</h1>",
    `<p><strong>We are based in Calgary, Alberta.</strong> ${escapeHtml(homeIntro)}</p>`,
    "<h2>What we promise</h2><ul>",
    "<li><strong>Authentic only.</strong> Officially licensed figures, plushies, cards and goods. No bootlegs, ever.</li>",
    `<li><strong>Packed for collectors.</strong> Every order is packed with care for collectors, and ships in ${SHIP.handlingMin}–${SHIP.handlingMax} business days.</li>`,
    `<li><strong>Tracked across Canada &amp; the US.</strong> Every parcel is tracked${freeShipping === null ? "" : `, and shipping is free over ${freeShipping}`}.</li>`,
    "<li><strong>Pre-orders you can count on.</strong> Reserve upcoming releases before they sell out; they ship the day they reach us.</li></ul>",
    `<h2>Meet us in person</h2><p>You'll find our table at anime conventions and community events. ${link("/events", "All events")}.</p>`,
    /<h2>Coming up<\/h2><ul>.*?<\/ul>/s.exec(events)?.[0].replace("<h2>Coming up</h2>", "") ?? "",
    `<h2>Talk to us</h2><p>Questions about an order, a pre-order or something you can't find? Email ${escapeHtml(SUPPORT_EMAIL)} or visit ${link("/support", "Help & support")}.</p>`,
  ].join("");
}

/** /support: keep in step with src/v3/support/Support.tsx. */
function supportBody(config) {
  const shipping =
    config?.shippingStandardCents != null && config.freeShippingThresholdCents != null
      ? `Standard shipping is ${money(config.shippingStandardCents)}${config.shippingExpressCents != null ? ` and express is ${money(config.shippingExpressCents)}` : ""}. ${config.freeShippingThresholdCents > 0 ? `Orders of ${money(config.freeShippingThresholdCents)} or more ship free. ` : ""}All prices are in CAD.`
      : "Shipping costs are shown in your cart before you pay.";
  const qa = (id, q, a) => `<h3 id="${id}">${escapeHtml(q)}</h3><p>${a}</p>`;
  return [
    "<h1>Help &amp; support</h1>",
    "<p>Questions about an order, a pre-order or a product? Email us and we'll get back to you.</p>",
    `<h2>Contact us</h2><p>${escapeHtml(SUPPORT_EMAIL)}. For order questions, include your order number. Spin Hobby is based in Calgary, Alberta; ${link("/events", "meet us at events")}.</p>`,
    "<h2>Quick answers</h2>",
    qa(
      "shipping",
      "Where do you ship, and what does it cost?",
      `We ship across Canada and to the United States. ${escapeHtml(shipping)} For US orders, the destination country may charge duties or import taxes on arrival; those aren't included in what you pay us. See section 5 of our ${link("/legal/terms", "Terms of Service")}.`,
    ),
    qa(
      "order-status",
      "When will my order ship, and how do I track it?",
      `In-stock orders are packed within ${SHIP.handlingMin}–${SHIP.handlingMax} business days. When your order ships we email you the carrier and tracking number. ${link("/order-status", "Check your order status")} any time with your order number and the email you used at checkout.`,
    ),
    qa(
      "preorders",
      "How do pre-orders work?",
      `Pre-orders are charged when you check out and ship as soon as the item arrives; we email you when it's on its way. Release dates are set by the maker and can move, so treat them as estimates. Cancellation terms for pre-orders are in section 6 of our ${link("/legal/terms", "Terms of Service")}.`,
    ),
    qa(
      "restock",
      "An item is sold out. Will it come back?",
      "Open the product and choose Notify me. Enter your email and we'll let you know when it's back in stock.",
    ),
    qa(
      "returns",
      "My item arrived damaged or isn't what I ordered",
      `Email us within 14 days of delivery with your order number and photos of the item and packaging, and we'll work out a replacement or refund. We don't take returns for a change of mind. Our full returns terms are in section 6 of the ${link("/legal/terms", "Terms of Service")}.`,
    ),
    qa(
      "payment",
      "Is paying on the site safe?",
      `Payments are handled by our payment providers. Your card details go straight to them and are never stored on our servers. More in our ${link("/legal/privacy", "Privacy Policy")}.`,
    ),
  ].join("");
}

/** /sold: keep in step with src/v3/sold/Sold.tsx. Lists sold pieces with a photo (a piece without one proves nothing). */
function soldBody(products) {
  const sold = products.filter((p) => isSold(p) && p.images?.length > 0).slice(0, 120);
  return [
    "<h1>Sold pieces</h1>",
    `<p>Most of what we bring from Japan is one of a kind. These pieces have found a home, at our convention tables and online. New finds arrive for every event: see ${link("/events", "where we will be next")} or ${link("/new-arrivals", "what just came in")}.</p>`,
    sold.length ? `<ul>${sold.map((p) => `<li>${link(productPath(p), p.name)}</li>`).join("")}</ul>` : "",
  ].join("");
}

/** /organizers (flag "organizerPage"): keep in step with src/v3/organizers/Organizers.tsx, the title and description above too. */
function organizersBody() {
  return [
    "<h1>Spin Hobby, a vendor for your event</h1>",
    "<p>We are a shop in Calgary, Alberta. Since 2022 we have brought authentic, officially licensed figures, plushies, trading cards, acrylic stands, keychains and more to conventions across Western Canada. <strong>Authentic only. No bootlegs, ever.</strong></p>",
    `<h2>The range</h2><p>We sell more than figures.</p>${sectionLinks()}`,
    `<h2>Where we have been</h2><p>${link("/events", "See the events page")} · ${link("/sold", "See all sold pieces")}</p>`,
    `<h2>Talk to us</h2><p>Running an event and looking for vendors? Write to us with the dates, the venue and the table size: ${escapeHtml(SUPPORT_EMAIL)}.</p>`,
  ].join("");
}

/** /glossary: the terms the app shows (GET /glossary). Keep in step with src/v3/glossary/Glossary.tsx. */
function glossaryBody(terms) {
  return [
    "<h1>Collector's glossary</h1>",
    "<p>New to anime figures? Here is what the words on our product pages mean.</p>",
    terms.length
      ? `<dl>${terms.map((t) => `<dt><strong>${escapeHtml(t.term)}</strong></dt><dd>${escapeHtml(t.meaning)}</dd>`).join("")}</dl>`
      : "<p>No terms yet. Check back soon.</p>",
  ].join("");
}

// ---------------------------------------------------------------- not found
/**
 * The page served, with status 404, for a product, series or category address that has no page. It is the app itself (so a visitor
 * still sees the shop, which shows its own "not found", or the page if the address is real but had no page at build time), with
 * "noindex" and a helpful text for crawlers. The app removes "noindex" when it shows a real page (useDocumentHead in src/v3/seo.ts).
 */
function notFoundPage(template) {
  return withPage(template, {
    title: "Page not found | Spin Hobby",
    description: "This page isn't at Spin Hobby any more. Browse what's in stock, or search the shop.",
    noindex: true,
    body: [
      "<h1>We couldn't find that page</h1>",
      "<p>The piece may have sold, or the link may be old. Most of our stock is one of a kind, so here is where to look next.</p>",
      `<p>${link("/new-arrivals", "Everything in stock")} · ${link("/", "The shop's home page")} · ${link("/sold", "Pieces that have sold")} · ${link("/support", "Help & support")}</p>`,
      sectionLinks(),
    ].join(""),
  });
}

/** Puts the hosting rules (see scripts/seo-rules.mjs) into dist/_redirects, which the build copies from public/_redirects. */
async function writeRules(rules) {
  const file = join(DIST, "_redirects");
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch {
    /* no file yet */
  }
  await writeFile(file, withRules(text, rules), "utf8");
}

// run as the build step, not when a test imports this file. Node resolves folder links (symlinks, junctions) in import.meta.url
// but not in process.argv[1], so compare real paths: a build reached through a linked folder must still write the SEO output.
const startedAsScript = () => {
  try {
    return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
};
if (startedAsScript())
  main().catch((error) => {
    console.error("[generate-seo] Failed:", error);
    process.exitCode = 1;
  });

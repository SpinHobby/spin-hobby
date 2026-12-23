// Where a visit came from, for the owner's "Where sales come from" report (Admin > Dashboard), inside the same promise as the
// rest of the shop's analytics (src/lib/analytics.ts): no cookies, no ids, and nothing at all when the browser asks not to be
// tracked (Do Not Track / Global Privacy Control).
//
// On the first page of a tab's visit it works out four short values and keeps them in sessionStorage (gone when the tab closes,
// never shared between visits): a coarse source from a fixed list, read from utm_source or else from the referring site's name
// (only the name is looked at; the address is never kept or sent), the link's utm_medium and utm_campaign, and the kind of page
// the visit landed on. Moving around the shop afterwards doesn't change them. They go with the step counts and with the checkout,
// so the API can count visits, orders and revenue per source.
import sections from "../seo/sections.json";

export const SOURCES = [
  "instagram",
  "discord",
  "google",
  "bing",
  "facebook",
  "tiktok",
  "youtube",
  "reddit",
  "ebay",
  "email",
  "direct",
  "other",
] as const;
export type Source = (typeof SOURCES)[number];
export type Landing = "home" | "section" | "series" | "product" | "events" | "other";
export interface VisitSource {
  source: Source;
  medium: string;
  campaign: string;
  landing: Landing;
}

const KEY = "spinhobby-source";

/** Does this browser ask not to be tracked? Then nothing is worked out, kept or sent. */
export function optedOut() {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.doNotTrack === "1" || nav.globalPrivacyControl === true;
}

/** Short names people put in utm_source for the same place. */
const ALIASES: Record<string, Source> = {
  ig: "instagram",
  insta: "instagram",
  fb: "facebook",
  yt: "youtube",
  tt: "tiktok",
  newsletter: "email",
  mail: "email",
};

/** Referring sites, by host name: webmail first, so mail.google.com is email and not Google search. */
const HOSTS: [RegExp, Source][] = [
  [/^(mail\.google\.com|outlook\.(live|office)\.com|mail\.yahoo\.com|mail\.proton\.me)$/, "email"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)(discord\.com|discordapp\.com|discord\.gg)$/, "discord"],
  [/(^|\.)google\.[a-z.]+$/, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)(facebook\.com|fb\.com|messenger\.com)$/, "facebook"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)reddit\.com$/, "reddit"],
  [/(^|\.)ebay\.[a-z.]+$/, "ebay"],
];

/** The same cleaning the API does: lower case, spaces as dashes, cut, and nothing outside letters, digits, dot, dash, underscore. */
const tag = (value: string | null, max: number) => {
  const t = (value ?? "").trim().toLowerCase().replace(/\s+/g, "-").slice(0, max);
  return /^[a-z0-9][a-z0-9._-]*$/.test(t) ? t : "";
};

const SECTION_PATHS = new Set(sections.sections.map((s) => s.path));

/** What kind of page an address is: the home page, a section or category, a series, a product, the events page, or another. */
export function landingOf(pathname: string): Landing {
  const path = pathname.replace(/\.html$/, "").replace(/\/+$/, "") || "/";
  if (path === "/") return "home";
  if (SECTION_PATHS.has(path) || path.startsWith("/category/")) return "section";
  if (path.startsWith("/series/")) return "series";
  if (path.startsWith("/product/")) return "product";
  if (path === "/events") return "events";
  return "other";
}

/** Works out a visit's source from the first page's address and the referring page (pure, so it can be tested). */
export function sourceOf(url: URL, referrer: string): VisitSource {
  const q = url.searchParams;
  const utm = tag(q.get("utm_source"), 40);
  let source: Source;
  if (utm) source = ALIASES[utm] ?? ((SOURCES as readonly string[]).includes(utm) ? (utm as Source) : "other");
  else {
    let host = "";
    try {
      host = referrer ? new URL(referrer).hostname.toLowerCase() : "";
    } catch {
      /* not an address: as if there were none */
    }
    // no referrer, or one from the shop itself (a reload, a link opened in a new tab): typed in, a bookmark or an app
    source = !host || host === url.hostname ? "direct" : (HOSTS.find(([re]) => re.test(host))?.[1] ?? "other");
  }
  return { source, medium: tag(q.get("utm_medium"), 30), campaign: tag(q.get("utm_campaign"), 60), landing: landingOf(url.pathname) };
}

let current: VisitSource | undefined;

/**
 * Called once when the site opens: keeps the tab's source, working it out if this is the visit's first page. A later page of the
 * same visit (a reload, a link in the shop) keeps the source the visit began with.
 */
export function rememberVisitSource() {
  if (optedOut() || location.pathname.startsWith("/admin")) return;
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) {
      current = JSON.parse(saved) as VisitSource;
      return;
    }
  } catch {
    /* storage blocked or unreadable: work it out again for this page */
  }
  current = sourceOf(new URL(location.href), document.referrer);
  try {
    sessionStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* storage blocked: kept in memory for this page only */
  }
}

/** This visit's source, to send with step counts and the checkout; undefined when the browser asks not to be tracked. */
export function visitSource(): VisitSource | undefined {
  return optedOut() ? undefined : current;
}

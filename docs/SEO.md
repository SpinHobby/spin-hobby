# Getting found on Google

The goal: when someone in Canada searches "anime figures Canada", "Frieren merch" or a product's name, Spin Hobby shows up.
The code below gives Google everything it needs to understand and rank the shop. Ranking itself also depends on things
outside the code (see "What only the shop can do").

## What the site does

| Piece | Where | What it gives Google |
| --- | --- | --- |
| A page per section | `/figures`, `/plushies`, `/trading-cards`, `/goods`, `/books-media`, `/new-arrivals`, `/pre-orders`, `/sale` | A page to rank for "anime figures Canada" and the like, with its own heading, intro and title. Copy lives in `src/seo/sections.json`. |
| A page per category | `/category/figures-scale-figures` | Long-tail searches ("scale figures Canada"). A top-level category named like a section points Google at the section page instead, so the two don't compete. The main categories have their own words, under `categories` in `src/seo/sections.json`, found by the page's address; any other gets a general sentence with its name in it. |
| A page per series | `/series/frieren-beyond-journey-s-end` | Searches for a show's merch. Series with two or more products are in the sitemap; a series with one product gets a page marked `noindex`, so its address still answers. A series with a Japanese title among its alternate names shows the first one in its description and text, and in its Google title when the whole is at most 60 characters. |
| A page per product | `/product/<id>/<name>` | Product searches, with price, stock, condition and the JAN barcode (GTIN, only when its check digit is right) as structured data, so Google can show price and availability in results. A sold-out product's page says so and links to up to 8 similar pieces in stock (same series, then category, then type, then newest). |
| Condition | `src/seo/condition.js` | One rule decides new or not, from the condition and box condition staff chose (Admin > Products) and, where they chose nothing, "New" or "Sealed", from the item's name, category and description too: open box, opened, no box, used, pre-owned, junk, damaged, broken and missing parts are `used` for Google (`UsedCondition`, or `DamagedCondition` for junk and damaged), never `new`, and never get the "officially licensed" new-stock blurb. Tests: `npm run test:seo`. |
| Every in-stock product linked | section, category and series pages | Each hub lists every product that can be bought (sold ones after, at most 60), so a crawler reaches every in-stock product from the home page. `/new-arrivals` lists all in-stock stock. |
| Help pages with text | `/events`, `/about`, `/support`, `/sold`, `/glossary` | Their text at build time: events from `src/v3/events/data.ts` and, where the `eventsFromAdmin` flag is on, the ones staff confirmed in Admin > Homepage > Events (a new one asks for a rebuild by itself), the glossary from the API, sold pieces from the catalogue, the rest kept in step with the app's pages by hand. Calgary, Alberta is stated on the home, about and support pages. `/organizers` (the page to link on convention forms) gets one too, and its line in the sitemap, on a site where the `organizerPage` flag (`src/features.ts`) is on. |
| Not found | `404.html`, rules in `_redirects` | See "Addresses that don't exist" below. |
| Real text in every page | `scripts/generate-seo.mjs` | Each page above is written at build time with its heading, intro and links inside the page, so crawlers that don't run JavaScript still read it. The app replaces it when it starts. |
| Breadcrumbs | every landing and product page | "Spin Hobby › Figures › Scale Figures" under the result instead of a bare address. |
| Shop details | `index.html` (OnlineStore) | Name, logo, email, founding year, the countries served and social profiles, for the knowledge panel and site name. |
| Sitemap | `/sitemap.xml` | Every page above with its last-changed date. |
| Google Shopping feed | `/google-shopping.xml` | Every product with a photo and a price for Google Merchant Center's free listings: condition, GTIN (else `identifier_exists` no), brand (the admin's maker, else a maker certain from the product line or named in the title), Google product category (from the shop category, type or name) and the shipping rate. Products without a photo or at $0 are left out: Google refuses them. |
| Internal links | header menu, sidebar categories, footer, home "Popular series" | Real links between pages, which is how Google discovers and weighs them. |

Staging is never indexed: its build writes a `robots.txt` that disallows everything.

## Addresses that don't exist

The build writes `404.html` (the app, with `noindex`, the title "Page not found" and links onward) and adds these rules to
`dist/_redirects` (scripts/seo-rules.mjs, tested by `npm run test:seo`), just before its catch-all line `/* /app.html 200`, so
after any other rule there, such as `/assets/*`:

1. `/product/<id>` and `/product/<id>/*` → 301 to the product's one address. Netlify only applies a rule that is not forced
   (`!`) when no file answers the address, so the real page is served as it is, and a link without the name or with an old
   name moves to it instead of being a duplicate.
2. `/series/*`, `/category/*` → `404.html` with status 404: a series or category without a page. Only written when the build
   could read the products (for series) and the categories, so a build whose API didn't answer never turns every address into a 404.

**Product addresses without a page are deliberately not a 404.** The site is rebuilt at most every 6 hours after the stock
changes (`SITE_REBUILD_MIN_HOURS` on the server, and only when `SITE_BUILD_HOOK_URL` is set), so a product added since the last
build has no page yet. Its address gets the app with status 200, as before, so Google, Merchant Center and link previews
(Discord, Facebook, Instagram) can read it straight away; the app shows "This product isn't available" for an id that never
existed. The cost: such an address is a soft 404 to crawlers. A new series or category does answer 404 until the next build
(rarer, and its products are reachable on their own).

Everything else still gets the app with status 200 (`/figures`, `/account`, and also unknown top-level addresses: a real 404
for those needs the app's routes listed in `_redirects` and the catch-all changed to a 404).

## What only the shop can do (accounts and decisions)

Do these once, in this order. Each needs the shop owner's Google account.

1. **Google Search Console** (https://search.google.com/search-console): add the property `spinhobby.com` as a *Domain*
   property and verify it with the DNS record it gives you (at your domain registrar or Netlify DNS). Then, under
   *Sitemaps*, submit `https://spinhobby.com/sitemap.xml`. Search Console shows which pages are indexed, what people
   searched to find you, and any problems.
2. **Google Merchant Center** (https://merchants.google.com): create the account for Spin Hobby (country: Canada,
   currency: CAD), verify and claim `spinhobby.com` (it can reuse Search Console), set **shipping** (your standard and
   express rates and the free-shipping threshold) and **returns** (match your Terms of Service), then add a product source:
   *scheduled fetch* of `https://spinhobby.com/google-shopping.xml`, daily. Turn on **free listings**.
3. **Google Business Profile** (https://business.google.com), if Spin Hobby has a pickup point or attends events at a set
   area: set it up as a service-area business (you can hide the address) with the website, logo and photos. It helps
   "anime store near me" searches and shows reviews.
4. **Reviews.** Ask happy customers to leave a Google review (Business Profile) and, once Merchant Center is running,
   consider *Google Customer Reviews* (an opt-in survey after checkout). Stars in results lift clicks a lot.
5. **Links from other sites.** Google trusts a shop more when others link to it: convention exhibitor pages (ask each
   event you attend to link your site), local anime clubs and university clubs, Reddit communities where self-promotion
   is allowed, MyFigureCollection's shop listing, and your Instagram and Discord bios.

## Things to fix in the content

- **Returns policy** (Terms of Service, section 6): 14 days to report a damaged, defective or wrong item; no returns for
  a change of mind. Enter exactly this in Merchant Center.
- **Product information.** On 2026-10-21 the live shop had 1,112 products, but only 2 with a real description, none with
  a JAN code and none with a series. Series pages, barcodes and brands only appear once those are filled in.
- **Japanese titles.** Add a show's Japanese title to its series as an alternate name (リゼロ for Re:Zero) in
  Admin > Series, one name per line. Only the first one written in Japanese is made public, so put the title shoppers
  should see before any other Japanese name. The app shows it at once; the page Google reads has it after the next build of the site.
- **Product descriptions.** Products with their own description (a few sentences: what it is, size, maker, series,
  character) rank far better than the generic fallback. Gleamshelf can draft them.
- **Maker (brand).** Google Shopping asks for a brand on most products. The maker entered in the admin goes to the feed
  (`<g:brand>`) and each product page's structured data; fill it in for every product.

## When you change things

- New section or different wording: edit `src/seo/sections.json` (both the app and the build read it). A category's own words go under
  `categories`, with the exact address of its page; an entry whose address no category has is not used. Name only what is true of
  every item there, used ones too: no stock, prices or "official".
- The title and description of a series page: `src/seo/seriesText.js`, which both read too.
- New address scheme: keep `slugify` the same in `src/v3/storefront/data.ts`, `scripts/generate-seo.mjs` and the API's
  `src/modules/catalog/slug.ts`.
- Check a page the way Google sees it: Search Console → *URL inspection*, or https://search.google.com/test/rich-results
  for the structured data.

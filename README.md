# Spin Hobby website

The shop at [spinhobby.com](https://spinhobby.com): the storefront, checkout, and the staff admin (`/admin`). React, TypeScript and Vite, styled with
SCSS. The API it talks to is the separate `spin-hobby-server` repo.

**New here? Read [START-HERE.md](START-HERE.md) first:** setup, finding your way around, building a page, feature flags
and making a pull request, in that order.

## Run it on your computer

Setting up from scratch, with the API and the editor too: [SETUP.md](SETUP.md) covers all three repos.

1. Start the API with sample data: in the `spin-hobby-server` folder, `npm run dev:local` (its `docs/INTERNS.md` explains the first-time setup). Wait for
   it to say it is ready.
2. Here: `npm ci`, then `npm run dev`, and open http://localhost:3000. The admin is at http://localhost:3000/admin (sign in with the test account
   `dev:local` prints).

In development the website calls the API at `http://localhost:8080`; set `VITE_API_URL` to use another one.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | The website at http://localhost:3000, reloading as you edit |
| `npm run build` | Typecheck, build to `dist/`, and write the pages search engines read (`scripts/generate-seo.mjs`) |
| `npm run lint` | ESLint; must pass with no warnings |
| `npm run format` / `npm run format:check` | Prettier: fix / check the formatting of every file |
| `npm test` / `npm run test:watch` | Vitest: run the tests once, or rerun them as you edit |
| `npm run preview` | Serve the built `dist/` locally |
| `npm run test:browser:shop -- --api ../spin-hobby-server` | The buying path in real browsers, against a local shop it starts ([CONTRIBUTING.md](CONTRIBUTING.md), "Browser tests") |
| `npm run check:release -- https://spinhobby.com` | After a release: what the live site now serves (below) |

Before pushing: `npm run lint && npm run format:check && npx tsc --noEmit && npm test`.

Open this folder itself in VS Code (or the workspace file one level up) so its settings apply: Prettier formats a file when you save it, and every file
is already formatted, so a save changes only what you typed. The commit that formatted everything is listed in `.git-blame-ignore-revs`; run
`git config blame.ignoreRevsFile .git-blame-ignore-revs` once so `git blame` skips it.

## Tests

`npm test` runs the suite once (Vitest, in a browser-like `jsdom` environment); `npm run test:watch` reruns it as
you edit. A new test goes in a `*.spec.ts` (or `.spec.tsx` for one that renders a component) file next to the
code it covers — `src/v3/format.spec.ts` sits beside `src/v3/format.ts`, the same layout as `spin-hobby-server`.
`jsdom` gives the tests a `document` and `localStorage`, so hooks that read `localStorage` (like the cart) need
no extra setup beyond clearing it in `beforeEach`.

What's covered today: prices (`src/v3/format.spec.ts`), the cart (`src/v3/storefront/data.spec.ts`), and a
product card's buttons (`src/components/shop/ProductCards.spec.tsx`).

## Where things are

| Path | What |
| --- | --- |
| `src/components/` | The shared building blocks (buttons, fields, tables, drawers…). Build pages from these: see its README and http://localhost:3000/ui-kit |
| `src/v3/storefront/` | The shop: home, section, category, series and product pages, cart |
| `src/v3/admin/` | The staff admin |
| `src/v3/checkout/` | Checkout and payments |
| `src/features.ts` | Features that are on locally, on staging, or on the live site |
| `docs/SEO.md` | How the shop gets found on Google |
| `docs/PRODUCT-3D.md` | A product's 3D model on its page and in AR (switch `product3d`) |

The buying path also has tests in real browsers (`e2e/`): see "Browser tests" in [CONTRIBUTING.md](CONTRIBUTING.md).

## After a release

Once Netlify says the site is published, from the released commit:

```sh
npm run check:release -- https://spinhobby.com                      # or https://spin-hobby-staging.netlify.app
```

It prints PASS, FAIL or SKIP for each check and ends with exit code 1 when one failed: the main pages, a year's cache for built files and
none for pages, a real 404 for a missing file, the security headers, Apple Pay's domain file, `robots.txt` (the live site open to search
engines, staging closed), the sitemap, the Google Shopping feed, 20 product pages against the feed's prices, and the `.ca` addresses. It also
names the commit the site was built from when the build says it. It only reads (no sign-in, no order), so it is safe against the live site. What failed
is asked once more after 15 seconds, in case the release was still going out. A local copy is checked as open to search engines;
`--closed` checks it as staging.

## Branches and deploys

Work on a branch from `staging` and open a pull request into `staging`: step by step, and what you may and may not do
with branches, in [CONTRIBUTING.md](CONTRIBUTING.md). Netlify builds the `staging` branch as the staging site
(https://spin-hobby-staging.netlify.app, test data and sandbox payments) and `production` as the live site. Changes reach the live site when `staging` is merged
into `production`.

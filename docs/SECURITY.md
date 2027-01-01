# Security headers and the Content-Security-Policy

Shoppers' and staff's sign-ins are kept in the browser's localStorage (`src/lib/api.ts`), and the storefront and the admin share
one address. A script that got into any page (a compromised outside script, a bug that lets text be read as HTML) could read an
owner's sign-in and use the admin. The Content-Security-Policy is what stops such a script from running at all.

## What is sent today

| Header                              | Where it is set                     | What it does                                                                                       |
| ----------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------- |
| Content-Security-Policy-Report-Only | `scripts/csp.mjs` → `dist/_headers` | The full policy below, **report-only**: nothing is blocked, browsers report what would be.         |
| Content-Security-Policy             | `netlify.toml`                      | `frame-ancestors 'self'` only (enforced): no other site may show the shop in a frame.              |
| X-Frame-Options                     | `netlify.toml`                      | The same, for older browsers.                                                                      |
| X-Content-Type-Options              | `netlify.toml`                      | `nosniff`: a file is only ever run as the type it was sent as.                                     |
| X-Permitted-Cross-Domain-Policies   | `netlify.toml`                      | `none`: no Flash or PDF plug-in may read the site's data.                                          |
| Referrer-Policy                     | `netlify.toml`                      | Other sites see only `https://spinhobby.com`, never the page (an order link, a search).            |
| Permissions-Policy                  | `netlify.toml`                      | Camera and microphone for the site itself only; no location, USB, serial, HID or Bluetooth.        |
| Strict-Transport-Security           | Netlify, automatically              | `max-age=31536000`: browsers only use https for a year. See "Owner decisions".                     |

The policy is written at build time, not in `netlify.toml`, for two reasons: the API's address differs between the live site and
staging (`VITE_API_URL`), and the inline code it allows is named by hashes that must match the pages exactly as built. The build's
last step (`node scripts/csp.mjs`) reads every page in `dist/`, hashes each inline script and inline event handler, and adds the
policy for every address to `dist/_headers` (next to staging's noindex header). It stops the build if the pages carry more than six
different inline scripts: code that differs per page belongs in the app, not inline.

## The reports

Browsers send what the policy would block to the API (`POST /csp-reports`), which writes one line per report in the server's logs
on Render, marked `CSP`:

```
WARN [CSP] would block script-src-elem https://evil.example/x.js on /checkout (from https://spinhobby.com/assets/build/index-abc.js:12)
```

**Where to read them:** the owner's card **Security policy reports** at the bottom of Admin > Settings. It says in one sentence
whether the last 7 days were clean, lists each kind of report with how often and when it was last seen, and ticks the parts of the
checklist below that the shop's own numbers show. A new report is there within about a minute. The API keeps the counts per shop day
for 60 days (`csp_reports_daily`), at most 300 different reports a day and the rest of that day counted together, and nothing about
who sent one: no address, browser or search. Anyone can post a made-up report, so read the words in the table as a claim, and do not
open an address from it. The log lines stay, with the line number the card leaves out.

The card calls a week clean only when reports were counted for the whole of it, every finished day had visits, and nothing but the
expected was reported. Expected is what "Known gaps" below names: Pyodide from `cdn.jsdelivr.net` on an admin page. On any other page
that same address is listed as one to look at.

Reports caused by browser extensions (which inject their own code into every page) are dropped. Past 30 reports a minute from one
address the rest are dropped quietly, and reports never count against a shopper's request allowance, so a page with many
blocked pictures cannot get the shopper's cart refused.

**Reading them:** a line for an address the shop really uses (a new payment host, a new picture host) means a source is missing:
add it to `SOURCES` in `scripts/csp.mjs` with its reason. Anything else (an unknown host, inline code on a page that has none)
is either a browser add-on that slipped through or exactly what the policy is for.

## Turning it on (enforcing)

After **a week of clean reports on the live site** (the card in Admin > Settings; it ticks the week, the card checkout and the PayPal
checkout by itself, the rest is checked by hand) that included at least one real card checkout, one Google Pay or Apple Pay
checkout if the shop offers them, a PayPal checkout if PayPal is on, the home page playlist, and a session of the admin's photo
tools (Gleamshelf editor, barcode scanner). The 3D view is not in that list because `product3d` is off on the live site, so the live
site can never report it; see "3D models" below before switching it on.

1. In `scripts/csp.mjs`, change the one line

   ```js
   export const ENFORCE = false;
   ```

   to

   ```js
   export const ENFORCE = true;
   ```

   The header becomes `Content-Security-Policy`; the policy and its report address stay the same.

2. Merge to staging, check a sandbox checkout and the admin there, then release as usual.

To go back, set it to `false` again: report-only never blocks anything.

### 3D models

A product's 3D view downloads its `.glb` file with `fetch`, which the policy checks under `connect-src`. Staff paste the model's
address in the admin and the server accepts any https address, so the policy cannot know every host; it allows one, the shop's own
Supabase Storage (`https://*.supabase.co`, `MODEL_HOSTS` in `scripts/csp.mjs`). Before `product3d` is switched on in production:

- keep the models in the shop's Supabase Storage, or add the host they are kept on to `MODEL_HOSTS` (with its reason), and
- open a product's 3D view on staging with the policy enforced (or report-only, and check the reports) and see the model turn.

A model at any other address shows as a `connect-src` report while report-only, and fails to load once enforced.

**Tried on 2026-12-23**, with a staging-style build served on a local computer with the policy enforced, in headless Chrome at desktop
and phone size: a product's 3D view opened, showed the model with its pictures and turned when dragged, and nothing was blocked. The
model was a made-up box (a plain `.glb` with one JPEG picture inside), answered in the browser as if from a `supabase.co` address. The
first try showed the box without its picture: the viewer unpacks the pictures inside a model and reads them back with `fetch` from
`blob:` addresses, so `connect-src` now allows `blob:`.

**Not tried:** a real phone, Safari or Firefox, "See it on your shelf" (AR), one of the shop's own models, a model in the shop's real
storage, and compressed models (Draco, KTX2), whose decoders the shop does not host.

## The policy

`node scripts/csp.mjs --print` (after a build) prints it for the current settings. For the live site it is:

```
default-src 'self';
script-src 'self' 'sha256-…' 'sha256-…' 'unsafe-hashes' 'wasm-unsafe-eval' https://*.squarecdn.com https://js.squareup.com https://js.squareupsandbox.com https://*.cardinalcommerce.com https://pay.google.com https://www.paypal.com
  https://www.sandbox.paypal.com https://www.paypalobjects.com https://www.youtube.com;
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://*.squarecdn.com;
font-src 'self' data: https://fonts.gstatic.com https://*.squarecdn.com https://d1g145x70srn7h.cloudfront.net;
img-src 'self' data: blob: https://api.spinhobby.com https://items-images-production.s3.us-west-2.amazonaws.com
  https://items-images-sandbox.s3.us-west-2.amazonaws.com https://*.supabase.co https://i.ytimg.com https://cdn.polyhaven.com
  https://*.squarecdn.com https://*.paypal.com https://www.paypalobjects.com https://www.gstatic.com;
connect-src 'self' https://api.spinhobby.com https://pci-connect.squareup.com https://*.squarecdn.com
  https://pci-connect.squareupsandbox.com https://*.squareup.com https://*.squareupsandbox.com https://*.cardinalcommerce.com
  https://o160250.ingest.sentry.io https://pay.google.com https://www.youtube.com https://www.paypal.com https://www.sandbox.paypal.com
  https://www.paypalobjects.com https://*.supabase.co blob: https://api.polyhaven.com https://huggingface.co https://*.huggingface.co https://*.hf.co https://storage.googleapis.com;
frame-src 'self' blob: https://www.youtube-nocookie.com https://www.youtube.com https://*.squarecdn.com https://*.squareup.com
  https://*.squareupsandbox.com https://*.cardinalcommerce.com https://pay.google.com https://www.paypal.com https://www.sandbox.paypal.com;
worker-src 'self' blob:;
object-src 'none';
base-uri 'self';
frame-ancestors 'self';
report-uri https://api.spinhobby.com/csp-reports
```

`frame-ancestors` is only in the enforced form: browsers ignore it in a report-only policy, and `netlify.toml` already
enforces it, so the report-only header leaves it out.

The two hashes are the theme script in each page's head (it picks light or dark before the first paint) and the Google Fonts
stylesheet's `onload` handler (`index.html`). Change either and the build hashes the new text; nothing to update by hand.

Every source, with the reason it is there, is in `SOURCES` in `scripts/csp.mjs`; a test (`npm run test:csp`) fails if one has no
reason. In short:

- **The site itself** (`'self'`): the app's code and styles, pictures, Netlify's image service, the admin's document previews and
  workers.
- **The API** (`https://api.spinhobby.com`, staging's on staging): every call the shop makes, its pictures, the shop's own
  analytics and error reports, and these CSP reports.
- **Square**: the card form (Square's CDN, `*.squarecdn.com`, which serves both the live and the sandbox form), its fields' frames, card checks (3-D Secure,
  `cardinalcommerce.com`), Google Pay through Square, Square's fonts and its error reporting, as Square's own CSP guidance lists.
  The card form cannot be loaded in a local test, which is why the first enforced week starts only after real checkouts were
  reported clean.
- **PayPal**: its buttons and pay window, only used when PayPal is the shop's payment provider.
- **Google Fonts**: the stylesheet and the font files.
- **YouTube**: the playlist player's code, its frame (`youtube-nocookie.com`), thumbnails, and the track titles the playlist
  reads from YouTube's oEmbed (`connect-src https://www.youtube.com`).
- **Pictures and models**: Square's product photos, photos uploaded through the admin and 3D model files (Supabase Storage), the
  pictures inside a model (`connect-src blob:`), Poly Haven textures in the admin.
- **The admin's photo tools** (Gleamshelf editor): on-device models from Hugging Face and Google's MediaPipe storage, fetched as
  data, never run as scripts; WebAssembly (`'wasm-unsafe-eval'`, which allows WebAssembly and not `eval`).

What the policy does **not** allow, on purpose: inline scripts other than the hashed ones, `eval`, plug-ins, a `<base>` tag
pointing elsewhere, and loading code from any other site.

## Known gaps

- `style-src` keeps `'unsafe-inline'`: PayPal's buttons and Square's form add inline styles, and so do parts of the app. Styles
  cannot run code; the scripts are what the policy guards.
- The Gleamshelf editor's Model mode loads Python (Pyodide) from `cdn.jsdelivr.net`. That host serves any npm package, so allowing
  it would let an attacker's script in; it is left out. Model mode's Python step will show up in the reports (the card in Admin >
  Settings marks it as expected) and would be blocked when enforced, until Pyodide is served from the shop's own address.
- The 3D viewer was checked with a sample model on a local computer only (see "3D models" for what was not tried), and the live site
  cannot report it while `product3d` is off there. Its code comes from the site itself and its decoders are pointed at the site's own
  `/model-decoders/` (`src/v3/storefront/modelViewerChunk.ts`); its model files must be on a host in `MODEL_HOSTS` (see "3D models").
- Square's hosts are the ones Square's Web Payments SDK CSP guidance lists; the card form cannot load in the local test shop, so
  they are proven only by a sandbox checkout on staging and the live reports. Do one staging sandbox checkout before enforcing.
- `form-action` is not set: some 3-D Secure card checks post a form to the card issuer's own address, which no list can name.

## Owner decisions

- **HSTS `includeSubDomains`** (and later `preload`): makes browsers use https for every `*.spinhobby.com` address. It cannot be
  undone for a year in browsers that saw it, so first make sure every subdomain answers on https (the API, and any address used for
  email links or tracking). Then add `Strict-Transport-Security = "max-age=31536000; includeSubDomains"` to `netlify.toml`.
- **Shorter admin sessions**: the policy makes stealing a sign-in much harder; keeping staff sign-ins short-lived limits the harm if
  one is ever taken.

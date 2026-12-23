# A product's 3D model

A product can have one 3D model: shoppers turn it round on the product page and, when its real height is known, see it on their own
shelf in AR at that size. Switch: `product3d` in `src/features.ts` (on locally and on staging, off on the live site until the owner
says).

| Piece | Where | What it does |
| --- | --- | --- |
| The model's data | `model` on `Product` (`src/v3/types.ts`) | The address of its `.glb` file (kept outside the shop), what it is (`box`, `scan` or `ai`), the sentence shown with it (`label`), the real height in mm (or null) and an optional still picture. The API leaves the key out when a product has no model or a hidden one. |
| "3D" button | `Gallery` in `src/v3/storefront/ProductPage.tsx`, `.sf-pp__3d` in `storefront.scss` | Top right of the big photo. The photos, their order and their count are untouched: the model is never one of `p.images`. |
| The 3D view | `src/v3/storefront/ModelDialog.tsx`, `.sf-3d` in `storefront.scss` | Full screen. Drag turns the model; it never turns by itself. The `label` is always shown beneath it. "Real size: 23 cm tall" and "See it on your shelf" (AR, fixed size, on the floor or a shelf) appear only with a real height; a device that cannot do AR gets one plain line instead. A model that cannot load gets a line and Try again. |
| The viewer's code | `src/v3/storefront/modelViewerChunk.ts` | `@google/model-viewer` (Apache-2.0, with three.js inside), fetched only when a 3D view opens, never in the shop's first download. Its Draco and KTX2 decoders point at this site's `/model-decoders/`, which is not hosted yet: models must be plain `.glb` files until they are. A compressed model never finishes loading (the site answers that folder with its page), so after 30 s with no progress the 3D view says it could not load and offers Try again. |
| Staff | "3D model" in a product's admin page (`src/v3/admin/ProductModel3D.tsx`) | The file's address, what it is, the shoppers' sentence (a suggestion per kind, editable), the real height in cm, "Hide from the website", Save, Preview (the same 3D view) and Remove (asks first). |

The model files the shop makes are written in metres at real size, so the viewer never rescales them; the height is only said. Server
side: the `product_models` table, the `model` column of `storefront_products` and `GET/PUT/DELETE /admin/products/:id/model` in
spin-hobby-server (its docs/ARCHITECTURE.md, "A product's 3D model").

## Start 3D: the photo computer makes the model

Where `product3d` is on, a product's "3D model" section starts with **Start 3D** (`src/v3/admin/ModelJobPanel.tsx`, the server's
answers typed in `src/v3/admin/modelJobs.ts`); the fields above sit under **Set it by hand**. The shop's photo computer (Gleamshelf's
worker) does the work through a model job; the shop server only passes messages and small thumbnails, never the model file.

| State (`status`) | What staff see | What they can do |
| --- | --- | --- |
| no job | One line on what will happen | **Start 3D** (`POST /admin/products/:id/model-job`). With no photo computer paired, the server's own message is shown. |
| `queued`, `finding` | "Looking for photos of this item", the photo computer's step and percentage, time since it started | **Cancel** (`POST /admin/model-jobs/:jobId/cancel`) |
| `found`, not ready | Every photo found (small copy, where it is from: "Maker's photo · site", "From the web · site" or "Your photo"; what it shows; why it does not count), "Not enough yet: …" from `missing`, the notes | **Look again** (a new job) after adding photos |
| `found`, ready | The same, plus "Enough to make a 3D model: a front, a back and 2 more.", ticks on the photos Gleamshelf chose (numbered in the order they are sent), the engines (ones not ready greyed with why), the real height in cm read from the maker's page (and the text it came from), the sentence the model will carry (see "The sentence before Generate" below), "runs on the shop's own photo computer and costs nothing", and, when `sources.confirm` is set, that sentence with a box that is not pre-ticked | Tick 2 to 6 usable photos (the first ticked front goes first); for a one-photo engine, the front and at most one back (below); change the height; tick "Yes, these photos show this exact product" when asked; **Generate 3D model** (`POST /admin/model-jobs/:jobId/generate`), **Look again** |
| `make_queued`, `making` | "Making the 3D model", step and percentage | **Cancel** |
| `made` | The model's sentence exactly as the server returns it, and real size; whether it is the product's model (hidden or on the website), or kept with the job while the product shows another model ("Another 3D model is on the website for this product now. It stays there until you show this new one.") or has none | **Preview** (always this job's model, the shoppers' 3D view), **Show on the website** or **Show this one instead** (`POST /admin/model-jobs/:jobId/use`, body `{ hidden: false }`, then the product's model is read again; when it is already the product's model, hidden, the product-model `PUT` with `hidden` false so by-hand edits stay), **Hide from the website** (`PUT /admin/products/:id/model`, `hidden` true) and **Remove** (asks first) once it is the product's model, **Start again** |
| `failed`, `cancelled` | The error in plain words | **Try again** (`POST /admin/model-jobs/:jobId/retry`, failed only), **Start again** |

**Know the product's page?** Wherever Start 3D or starting again is offered, staff can paste the address of the maker's page and press
**Use this page**: Start is sent with `{ page }`, and the photo computer takes the photos from that page and searches nothing. An empty or
non-https address is stopped on the screen; the job then shows "From the page you gave: webshop.example" (the site, without "www."), and a server too old to
take a page says so in one line.

A made model is written by the server as the product's model with `kind` 'ai' and **hidden**, but only when the product has no model
or a hidden one: nothing reaches shoppers until someone previews it and shows it. When the product's model is on the website, the
server leaves it exactly as it is and keeps the new model with the job (`model.onProduct` false); the made screen says so and its
button reads **Show this one instead**. For a model that is not the product's yet, Show goes through
`POST /admin/model-jobs/:jobId/use`, which writes THIS job's model as the product's, replacing whatever is there; the section then reads
`GET /admin/products/:id/model` again, and from then on the usual Hide and Remove apply. When the job's model already is the product's
model (hidden), **Show on the website** uses the product-model `PUT` with the saved fields and `hidden` false, as before: `/use` would
rewrite the label and height from the job and drop the poster, losing anything changed under **Set it by hand** for the same address.
Which case applies is decided by the product's model as last read (`saved.url === model.url`), which is fresher than the job's
`onProduct` after a hide or remove here. A server from before `/use` (its catch-all 404 "Route not found.") says one plain line ("The
shop's server is too old to show this model from here…").

**The sentence before Generate.** It is the chosen engine's `wouldSay` when it has one, else `sources.wouldSay` for a several-photo
engine. Each is written for Gleamshelf's own choice of photos, so it is introduced as "The model will carry this sentence" only when
exactly those photos are ticked; otherwise as "With the photos Gleamshelf chose, the sentence would be", with a line that the photo
computer writes the final one. With no sentence, a plain line says how the photo computer writes it. On the made screen the model's
`label` is shown as the server returns it; when `model.laid` is given the screen adds no photo count of its own.

**One-photo engines (`photos` 1).** The engine makes the shape from the front; the photo computer then lays the real front photo, and
a back photo when one is sent, over the shape. The ticked front cannot be unticked (ticking another front swaps it); ONE usable back
may be ticked too, prefilled when `sources.chosen` holds a usable back, with the line "The back photo is laid over the shape, so the
back is not a guess."; other photos cannot be ticked. `photoIds` is `[front]` or `[front, back]`. With no back ticked and no
sentence of the engine's own being the model's, the screen warns that the back and sides will be the AI's guess.

**Photos matched by a shop page's title (`sources.confirm`).** The sentence is shown above Generate with a box, never pre-ticked:
"Yes, these photos show this exact product". Generate stays disabled, with "Generate waits for your tick…" linked to it, until the box
is ticked; the request then carries `confirmed: true`. Photos from the web are marked "From the web · site" as before.

The fields added by the contract's evening amendments (`model.onProduct`, `model.laid`, `sources.confirm`, each engine's `wouldSay`,
`request.confirmed`) are optional in `modelJobs.ts`, so an older server or photo computer that leaves them out still works.

**Waiting for news.** The admin has no waiting route for model jobs (Imports waits at `/admin/imports/changes`; nothing like it exists
here), so while a job is `queued`, `finding`, `make_queued` or `making` the section asks `GET /admin/products/:id/model-job` every 15 s,
and only from the admin window being used (`inUse.ts`: visible and focused), plus once when the window is used again. A found, made or
stopped job is never asked about. The section is only mounted while the product is open, so closing it stops the asking.

**Accessibility.** Real buttons, checkboxes and radio buttons with labels; targets at least 44 px; when the pressed button goes away with
the old state, focus moves to the new state's heading (only if focus was in the section); each change of state is said politely once
(not on opening the product); no browser confirm or prompt dialogs. Everything is in the admin's own chunk: none of it loads on the
storefront.

The full contract (states, routes, the photo computer's side) is kept with the photo computer's code, outside this repo.

## Will it fit?

A collector buys by size, sight unseen. When a model with a real height has loaded in the 3D view, the view answers "will it fit my shelf?" before they buy. Code: `src/v3/storefront/ShelfFit.tsx` (with `ShelfFit.scss`), fetched on demand only after the model has loaded, so it adds almost nothing to the shop's first download (entry chunk 137.43 kB → 137.65 kB gzipped when it was added); the maths and the words are in `src/v3/storefront/shelfFitMaths.ts`, a small pure file with no React in it.

- **The full real size.** The viewer's `getDimensions()` (metres) gives width, height and depth: "Real size: 16.7 cm wide · 25.0 cm tall · 8.1 cm deep" ("Real size, in its box" for a box model), and one line saying the height is the size the shop set and width and depth come from the 3D model at that height (for a model made by AI the heading is "Approximate size" instead, and a line says its width and depth are estimates and may be off). If the file's height is more than 3% (PROVISIONAL: not measured on real model files) from the shop's real height, the file is not at real size: only "Real size: 25 cm tall" is shown, as before, and there is no fit check (never guess). Within 3% the shop's height is used and width and depth keep the file's proportions, so the numbers agree with "Real size".
- **Will it fit?** A button (closed at first on every product, so the model keeps its room) opens three boxes: the space's height (needed), width and depth (optional), in centimetres or inches (exactly 25.4 mm; switching converts what was typed, rounded down to 0.1, and switching straight back restores exactly what was typed; "30cm" is fine, "12in" while in centimetres and "1,000" are refused with a reason). Once a height is typed, and no box holds something that is not a number: a summary ("It fits the numbers you typed." / "It does not fit the numbers you typed: too tall."), a verdict per number ("Fits: 4.0 cm to spare above", "Too tall by 2.0 cm", "Fits side by side: 3 (9.9 cm left over)", "Too deep by 1.1 cm"), and, when width or depth only fits turned a quarter round, that fact (and "It is still too tall" when it is). Verdicts are decided on exact numbers; room to spare is rounded down and overflow up, so a rounded number never turns "does not fit" into "fits". The summary is announced politely once typing pauses. The numbers stay in this browser (`localStorage` key `spinhobby-shelf-space`, one for every product), are never sent anywhere, and Clear empties them; a blocked storage only means they are not kept.
- **The drawing.** A front view to scale in SVG: the space typed (its sides only when a width was typed), the item standing on the shelf (one, even when several fit side by side), the room above with its measure, and any part that sticks out hatched, outlined in dashes and named in words (beside the drawing and in its caption). Depth cannot be seen from the front, so a too-deep item is said in the caption. Colours are tokens only.
- If the panel's code cannot be fetched (offline, or a release replaced the files while the page was open), the view keeps "Real size: 25 cm tall" instead of failing.
- The admin's Preview opens the same view, so staff see the panel there too.
- **Honest words.** Nothing says the item will fit a shelf: every answer is about the numbers typed, and a line says they are only as right as the measurements.

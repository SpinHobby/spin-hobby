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
| `found`, ready | The same, plus "Enough to make a 3D model: a front, a back and 2 more.", ticks on the photos Gleamshelf chose (numbered in the order they are sent), the engines (ones not ready greyed with why), the real height in cm read from the maker's page (and the text it came from), the sentence the model will carry (only when exactly Gleamshelf's photos are sent; otherwise the sentence they would give, labelled so, and a line that the photo computer writes the final one; a ready engine that takes several photos is picked first), "runs on the shop's own photo computer and costs nothing" | Tick 2 to 6 usable photos (the first ticked front goes first; a one-photo engine takes exactly one front and says the back and sides will be the AI's guess), change the height, **Generate 3D model** (`POST /admin/model-jobs/:jobId/generate`), **Look again** |
| `make_queued`, `making` | "Making the 3D model", step and percentage | **Cancel** |
| `made` | The model's sentence and real size; whether it is hidden or on the website | **Preview** (the shoppers' 3D view), **Show on the website** / **Hide from the website** (the same `PUT /admin/products/:id/model`, `hidden` false or true), **Remove** (asks first), **Start again** |
| `failed`, `cancelled` | The error in plain words | **Try again** (`POST /admin/model-jobs/:jobId/retry`, failed only), **Start again** |

A made model is written by the server as the product's model with `kind` 'ai' and **hidden**: nothing reaches shoppers until someone
previews it and presses Show on the website. Starting again replaces the old job but leaves the product's model alone while the new
job looks and makes; when the new model is made it replaces the old one, hidden, so a model that was on the website is off it until
someone shows the new one (the server writes the made model over the product's model, as the contract's made step says).

**Waiting for news.** The admin has no waiting route for model jobs (Imports waits at `/admin/imports/changes`; nothing like it exists
here), so while a job is `queued`, `finding`, `make_queued` or `making` the section asks `GET /admin/products/:id/model-job` every 15 s,
and only from the admin window being used (`inUse.ts`: visible and focused), plus once when the window is used again. A found, made or
stopped job is never asked about. The section is only mounted while the product is open, so closing it stops the asking.

**Accessibility.** Real buttons, checkboxes and radio buttons with labels; targets at least 44 px; when the pressed button goes away with
the old state, focus moves to the new state's heading (only if focus was in the section); each change of state is said politely once
(not on opening the product); no browser confirm or prompt dialogs. Everything is in the admin's own chunk: none of it loads on the
storefront.

The full contract (states, routes, the photo computer's side) is kept with the photo computer's code, outside this repo.

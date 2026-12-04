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

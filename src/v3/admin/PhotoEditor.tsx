import { useState } from "react";
import { createPortal } from "react-dom";
import { GleamEditorModal, type GleamResult } from "@gleamshelf/react";
import "@gleamshelf/react/style.css";
import type { PhotoSide } from "../types";
import { PHOTO_SIZES, WEBSITE_ONLY_SIDE } from "./photoSize";

/**
 * The Gleamshelf photo editor, full screen. Loaded on demand from PhotoUploader so shoppers never download it.
 * Exports WebP: a product photo at the shop's photo size, or at another one picked here for this photo only; a homepage slide at 1600 px.
 * The upload limit is kept by whoever saves the result (preparedFromBlob), which can say so.
 */
export default function PhotoEditor({
  url,
  folder,
  shopSide,
  inSquare = false,
  onDone,
  onCancel,
}: {
  url: string;
  folder: "products" | "slides";
  /** The size the shop keeps product photos at, or the one chosen for this draft: what the choice starts from. Null when there is no choice: a photo that only the website uses, or no size chosen yet. */
  shopSide: PhotoSide | null;
  /** The photo is saved straight in Square, at the size picked. Any other goes there later, when the product does, at `shopSide`. */
  inSquare?: boolean;
  onDone: (result: GleamResult, maxSide: PhotoSide | null) => void;
  onCancel: () => void;
}) {
  const [side, setSide] = useState(shopSide);
  return (
    <>
      <GleamEditorModal
        open
        source={url}
        exportOptions={{ maxSize: folder === "slides" ? 1600 : (side ?? WEBSITE_ONLY_SIDE), type: "image/webp", quality: 0.82 }}
        doneLabel="Save photo"
        onDone={(result) => onDone(result, side)}
        onCancel={onCancel}
      />
      {folder === "products" &&
        shopSide !== null &&
        side !== null &&
        createPortal(
          <label className="sh ad-editor-size">
            Save at
            <select className="sh-input" value={side} onChange={(e) => setSide(Number(e.target.value) as PhotoSide)}>
              {PHOTO_SIZES.map((s) => (
                <option key={s.side} value={s.side}>
                  {s.name} ({s.side} px)
                </option>
              ))}
            </select>
            {!inSquare && side > shopSide && <span>In Square it will be kept at {shopSide} px.</span>}
          </label>,
          document.body,
        )}
    </>
  );
}

import { useEffect, useState } from "react";
import { GUESSED_FOCUS, focusStyle, type PhotoFrame } from "../photo";
import { FocusPicker } from "./FocusPicker";
import { clearFocus, loadFocus, saveFocus, type FocusMap } from "./photoFocus";

/**
 * Marks where the face is in one product photo (FocusPicker). The picture on the right is how the photo shows behind a home page
 * banner ad. Saves by itself (photoFocus.ts); "Let the shop guess" forgets the mark.
 */
export function PhotoFocusEditor({
  productId,
  url,
  onSaved,
  onClose,
}: {
  productId: string;
  url: string;
  /** Called with the product's points after a save or a reset. */
  onSaved?: (focus: FocusMap) => void;
  onClose: () => void;
}) {
  const [saved, setSaved] = useState<PhotoFrame | null | undefined>(undefined); // undefined: still loading

  useEffect(() => {
    let current = true;
    loadFocus(productId)
      .then((map) => current && setSaved(map[url] ?? null))
      .catch(() => current && setSaved(null));
    return () => {
      current = false;
    };
  }, [productId, url]);

  const keep = async (change: Promise<FocusMap>) => {
    const points = await change; // before the optional call, which skips its arguments when there is no onSaved
    onSaved?.(points);
  };

  return (
    <FocusPicker
      url={url}
      saved={saved}
      unmarked={GUESSED_FOCUS}
      label="Mark the face"
      help="Click the character's face. Where this photo is shown large and cropped (behind a home page banner ad), it is framed on that point. Product cards are not changed: they keep showing the whole product."
      unmarkedNote="No mark saved yet: the ring is the shop's guess."
      previewLabel="Behind a banner ad"
      preview={(focus) => (
        <span className="ad-focus__tile">
          <img src={url} alt="" style={focusStyle(focus)} />
        </span>
      )}
      saveLabel="Save face"
      resetLabel="Let the shop guess"
      onSave={(focus) => keep(saveFocus(productId, url, focus))}
      onReset={() => keep(clearFocus(productId, url))}
      onClose={onClose}
    />
  );
}

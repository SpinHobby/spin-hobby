import { BannerPhoto } from "../../components/shop/BannerAds";
import type { PhotoFrame } from "../photo";
import { FocusPicker } from "./FocusPicker";

/** The banner without a marked point: the photo's middle, not zoomed. */
const MIDDLE: PhotoFrame = { x: 50, y: 50, zoom: 1 };

/** Marks the point a banner ad's own photo is framed on (FocusPicker). It is saved on the ad, and goes when the photo does. */
export function BannerPhotoFocus({
  url,
  saved,
  onSave,
  onClose,
}: {
  url: string;
  saved: PhotoFrame | null | undefined;
  onSave: (patch: { photo_focus: PhotoFrame | null }) => void;
  onClose: () => void;
}) {
  return (
    <FocusPicker
      url={url}
      saved={saved ?? null}
      unmarked={MIDDLE}
      label="Mark the point to keep in view"
      help="Click the point to keep in view, for example a character's face. The banner crops the photo differently on phones and computers, and always keeps this point. The photo's left side fades out behind the words: if the point is there, move the slider to bring it out."
      unmarkedNote="Nothing marked yet: the banner shows the middle of the photo."
      previewLabel="On a phone"
      preview={(focus) => (
        <span className="ad-focus__banner">
          <BannerPhoto url={url} focus={focus} />
        </span>
      )}
      saveLabel="Save point"
      resetLabel="Use the middle"
      onSave={(focus) => onSave({ photo_focus: focus })}
      onReset={() => onSave({ photo_focus: null })}
      onClose={onClose}
    />
  );
}

import { formatBytes, type PreparedImage } from "./image";
import type { PhotoSide, StoreSettings } from "../types";

/** The size the API keeps photos at when it has no setting for it (an older server), and what it starts from. */
export const DEFAULT_PHOTO_SIDE: PhotoSide = 3072;

/**
 * What the shop can keep its product photos at (Admin > Settings > Photo size). The file sizes are of an upload from this admin, measured on
 * detailed photos (0.8, 2.7 and 5.0 MB): most are smaller.
 */
export const PHOTO_SIZES: { side: PhotoSide; name: string; cost: string }[] = [
  {
    side: 2048,
    name: "Standard",
    cost: "Up to about 1 MB a photo, the quickest to upload. A little soft when a shopper zooms in on a large screen",
  },
  { side: 3072, name: "High", cost: "Up to about 3 MB a photo. Sharp on phones and large screens, zoomed in too" },
  {
    side: 4096,
    name: "Maximum",
    cost: "Up to 5 MB a photo, the slowest to upload and save. Only worth it for photos with that much detail",
  },
];

/**
 * The size for the photos of a product that is only in our database. The website shows those as they are (only Square's photos are shrunk to
 * the size on the page: ../photo.ts), so a bigger one would be downloaded in full for every product card.
 */
export const WEBSITE_ONLY_SIDE = 1200;

/** The shop's photo size. */
export const shopPhotoSide = (settings: StoreSettings): PhotoSide => settings.photo_max_side ?? DEFAULT_PHOTO_SIDE;

/** What to say about a photo that could not be kept as big as asked: made smaller here to fit the upload limit, or by the server to fit Square. */
export function madeSmallerNote(image: PreparedImage, saved?: { width: number; height: number }): string {
  if (saved && Math.max(saved.width, saved.height) < Math.max(image.width, image.height))
    return `Made smaller to fit Square's limit: ${saved.width} × ${saved.height} px.`;
  if (!image.fitted) return "";
  const size = `${image.width} × ${image.height} px, ${formatBytes(image.blob.size)}`;
  return image.fitted === "size" ? `Made smaller to stay under 5 MB: ${size}.` : `Saved at a lower quality to stay under 5 MB: ${size}.`;
}

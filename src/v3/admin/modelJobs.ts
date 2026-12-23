// A product's 3D model job, as the admin sees it: the shapes of the shop server's answers (the contract between the shop server, the photo
// computer and the admin: states, routes and payloads), and the few plain helpers the "3D model" section needs. Admin only: nothing here
// is imported by the storefront.

/** Where a job is: looking for photos, photos back, making the model, made, or stopped. */
export type ModelJobStatus = "queued" | "finding" | "found" | "make_queued" | "making" | "made" | "failed" | "cancelled";

/** One photo the photo computer found for a product, with what it shows and whether it can be used for a model. */
export interface ModelSourcePhoto {
  /** Stable within the job (the picture's sha256, first 16 hex). */
  id: string;
  /** A small copy kept by the shop, for staff to look at. */
  thumbUrl: string;
  /** Where it came from; null for a shop file without a public address. */
  address: string | null;
  /** The host of the address, e.g. "segaplaza.jp". */
  site: string | null;
  from: "maker" | "web" | "shop";
  several: boolean | null;
  side: "front" | "back" | null;
  scene: boolean | null;
  cutOff: boolean | null;
  samePose: boolean | null;
  sure: boolean;
  usable: boolean;
  /** Plain words when not usable, e.g. "a scene, not a plain backdrop". */
  why: string | null;
}

/**
 * An engine the product's photo computer can run; `photos` 1 means it makes the shape from one front photo (a back photo may be sent
 * too: it is laid over the shape with the front, contract amendment A3).
 */
export interface ModelEngine {
  id: string;
  name: string;
  photos: number;
  ready: boolean;
  why: string | null;
  /**
   * The sentence a model from this engine would carry for Gleamshelf's own choice of photos (for a one-photo engine: the front, and a
   * back when there is a usable one). Older photo computers leave it out.
   */
  wouldSay?: string | null;
}

/** What the photo computer found (from status `found` on). */
export interface ModelSources {
  /** At most 14. */
  photos: ModelSourcePhoto[];
  /** Enough photos from enough sides. */
  ready: boolean;
  /** Photo ids Gleamshelf would use, in order (front first, then a back). */
  chosen: string[];
  /** Plain words, empty when ready. */
  missing: string[];
  /** Plain words, e.g. "3 of 7 photos could not be fetched". */
  notes: string[];
  /** The sentence a several-photo model from the chosen photos would carry (each engine may say its own: `ModelEngine.wouldSay`). */
  wouldSay: string | null;
  /**
   * Plain words staff must agree to before Generate, set when the photos were found on a shop's page and matched by its title only
   * (amendment A2); null or left out otherwise. Generate then sends `confirmed: true`, and only after a person ticked the box.
   */
  confirm?: string | null;
  engines: ModelEngine[];
  /** Real height read from the maker's page, when it says one. */
  heightMm: number | null;
  /** The text the height was read from, e.g. "全高約180mm". */
  heightFrom: string | null;
}

/** GET/POST /admin/products/:id/model-job and the /admin/model-jobs/:jobId/* routes answer `{ success, job }`. */
export interface ModelJob {
  id: string;
  productId: string;
  status: ModelJobStatus;
  /** 0 to 100 while finding or making. */
  progress: number | null;
  /** Plain words from the photo computer, e.g. "Reading photo 3 of 7". */
  step: string | null;
  /** Plain words, when failed. */
  error: string | null;
  sources: ModelSources | null;
  /** What staff asked to make. */
  request: { photoIds: string[]; engine: string; heightMm: number | null; confirmed?: boolean } | null;
  /** From `made`. */
  model: {
    url: string;
    label: string;
    engine: string;
    photoIds: string[];
    heightMm: number | null;
    seconds: number;
    bytes: number;
    /**
     * True when the product's stored model is this one (the same url). A model made while the product showed another one stays with
     * the job until staff press "Show this one instead" (POST /admin/model-jobs/:jobId/use, amendment A1). Older servers leave it out.
     */
    onProduct?: boolean;
    /** Which real photos were laid over the shape (one-photo engines, amendment A3); null when none was. */
    laid?: { front: boolean; back: boolean } | null;
  } | null;
  /**
   * The address of the product's page staff gave for this job (contract amendment A4): the photo computer took the photos from it and
   * searched nothing. Null when none was given; left out by a server from before A4 (which ignores a given page).
   */
  page?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The words for an address staff typed that is not a full https address (the same words the server refuses with). */
export const PAGE_REFUSED = "Give the full address of the product's page, starting with https://.";

/** The address staff typed for the product's page, trimmed; null when it is empty or not a full https address (the server checks the rest). */
export function pageOf(typed: string): string | null {
  const t = typed.trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    return u.protocol === "https:" && u.hostname ? t : null;
  } catch {
    return null;
  }
}

/**
 * The host of a page staff gave, without a leading "www." ("https://www.example.com/a" gives "example.com"), the same form Gleamshelf's
 * notes use for the same page; the address itself when it cannot be read.
 */
export function hostOf(page: string): string {
  try {
    return new URL(page).hostname.replace(/^www\./, "") || page;
  } catch {
    return page;
  }
}

/** The states in which the photo computer is (or is about to be) working, so the section looks for news. */
export const WORKING: readonly ModelJobStatus[] = ["queued", "finding", "make_queued", "making"];

/** The height typed in cm as whole millimetres; null when blank; undefined when it is not a height from 0.5 to 300 cm. */
export function heightMmOf(cm: string): number | null | undefined {
  if (!cm.trim()) return null;
  const n = Number(cm.replace(",", "."));
  if (!Number.isFinite(n) || n < 0.5 || n > 300) return undefined;
  return Math.round(n * 10);
}

/** "18" or "18.5" (cm) from millimetres, for a form field. */
export const cmOf = (mm: number) => String(Math.round(mm) / 10);

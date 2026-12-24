import { api } from "../../lib/api";

export interface PreparedImage {
  blob: Blob;
  dataUrl: string;
  type: string;
  width: number;
  height: number;
  originalBytes: number;
  /** What it took to stay under the upload limit: a lower quality, or a smaller size too. */
  fitted?: "quality" | "size";
}

/** The largest upload: the API stores photos of up to 5 MB. */
export const MAX_UPLOAD_BYTES = 5_000_000;

async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    // Respects EXIF orientation, so phone photos aren't sideways.
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

function toDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function draw(source: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser couldn't process this photo.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** The picture as WebP, or as a JPEG where the browser cannot make one (older Safari). */
async function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  let blob = await toBlob(canvas, "image/webp", quality);
  if (blob?.type !== "image/webp") {
    // a JPEG has no see-through parts: they would come out black
    const ctx = canvas.getContext("2d")!;
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    blob = await toBlob(canvas, "image/jpeg", quality);
  }
  if (!blob) throw new Error("Your browser couldn't process this photo.");
  return blob;
}

/** The lowest quality tried before the picture is made smaller instead: below it, the loss shows more than a smaller size does. */
const LOWEST_QUALITY = 0.6;

/** The picture under the upload limit: first at a lower quality, then also smaller, 85% of its width and height at a time. */
async function encodeToFit(full: HTMLCanvasElement, quality: number): Promise<Omit<PreparedImage, "dataUrl" | "originalBytes">> {
  let canvas = full;
  for (;;) {
    for (let q = quality; q >= LOWEST_QUALITY; q -= 0.1) {
      const blob = await encode(canvas, q);
      if (blob.size > MAX_UPLOAD_BYTES) continue;
      const fitted = canvas !== full ? "size" : q < quality ? "quality" : undefined;
      return { blob, type: blob.type, width: canvas.width, height: canvas.height, fitted };
    }
    canvas = draw(canvas, canvas.width * 0.85, canvas.height * 0.85);
  }
}

/** A photo made ready in the browser: longest side ≤ maxSize (never enlarged), in its own shape, WebP (JPEG fallback), under the upload limit. */
export async function prepareImage(file: File, maxSize = 1200, quality = 0.82): Promise<PreparedImage> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await decode(file);
  } catch {
    throw new Error("This photo format isn't supported here. Try a JPEG or PNG.");
  }
  const w = "naturalWidth" in source ? source.naturalWidth : source.width;
  const h = "naturalHeight" in source ? source.naturalHeight : source.height;
  const scale = Math.min(1, maxSize / Math.max(w, h));
  const canvas = draw(source, w * scale, h * scale);
  if ("close" in source) source.close();
  const image = await encodeToFit(canvas, quality);
  return { ...image, dataUrl: await toDataUrl(image.blob), originalBytes: file.size };
}

/** An uploaded product photo at most `maxSize` on its long side: the photo itself when it already is, otherwise a smaller copy, uploaded. */
export async function uploadedWithin(url: string, maxSize: number): Promise<string> {
  const blob = await (await fetch(url)).blob();
  const picture = await createImageBitmap(blob);
  const side = Math.max(picture.width, picture.height);
  picture.close();
  if (side <= maxSize) return url;
  return uploadPrepared(await prepareImage(new File([blob], "photo", { type: blob.type }), maxSize), "products");
}

/** Wraps an image the photo editor already sized and encoded, so it uploads like any prepared image. Only one over the limit is made again. */
export async function preparedFromBlob(blob: Blob, width: number, height: number): Promise<PreparedImage> {
  if (blob.size > MAX_UPLOAD_BYTES) {
    const source = await createImageBitmap(blob);
    const canvas = draw(source, source.width, source.height);
    source.close();
    const image = await encodeToFit(canvas, 0.82);
    // already saved once more than the photo it came from, so at best this is a lower quality
    return { ...image, fitted: image.fitted ?? "quality", dataUrl: await toDataUrl(image.blob), originalBytes: blob.size };
  }
  return { blob, dataUrl: await toDataUrl(blob), type: blob.type, width, height, originalBytes: blob.size };
}

/** Uploads an already-prepared image to the product-images bucket and returns its public URL. */
export async function uploadPrepared(image: PreparedImage, folder: "products" | "slides"): Promise<string> {
  const res = await api<{ url: string }>("/admin/uploads", {
    method: "POST",
    body: JSON.stringify({ data: image.dataUrl, contentType: image.type, folder }),
  });
  return res.url;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

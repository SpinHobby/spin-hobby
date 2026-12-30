import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { MAX_UPLOAD_BYTES, prepareImage, preparedFromBlob, uploadedWithin } from "./image";

vi.mock("../../lib/api", () => ({ api: vi.fn(async () => ({ url: "https://shop.test/smaller.webp" })) }));

/** The photo the page is given, and what each of its pixels weighs once saved at full quality. */
let photo = { width: 4000, height: 3000 };
let bytesPerPixel = 0.1;
let webp = true;

const sized = (size: number, type: string) => {
  const blob = new Blob(["x"], { type });
  Object.defineProperty(blob, "size", { value: size });
  return blob;
};
const file = (type = "image/jpeg") => new File(["x"], "photo", { type });

beforeEach(() => {
  photo = { width: 4000, height: 3000 };
  bytesPerPixel = 0.1;
  webp = true;
  vi.stubGlobal("createImageBitmap", async () => ({ ...photo, close: () => {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: () => {}, fillRect: () => {} } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done, type, quality) {
    // a browser without a WebP encoder answers with a PNG
    const made = type === "image/webp" && !webp ? "image/png" : type!;
    done(sized(this.width * this.height * bytesPerPixel * (quality as number), made));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("prepareImage", () => {
  it.each([
    [2048, 1536],
    [3072, 2304],
  ])("makes a 4000 px photo %i px, in its own shape", async (side, height) => {
    expect(await prepareImage(file(), side)).toMatchObject({ width: side, height, type: "image/webp", fitted: undefined });
  });

  it("never enlarges a photo", async () => {
    expect(await prepareImage(file(), 4096)).toMatchObject({ width: 4000, height: 3000 });
  });

  it("keeps the size it had without one asked for, which backgrounds rely on", async () => {
    expect((await prepareImage(file())).width).toBe(1200);
  });

  it("lowers the quality first to stay under the upload limit", async () => {
    bytesPerPixel = 0.5; // 5.4 MB at 0.9, 4.8 at 0.8
    const image = await prepareImage(file(), 4096, 0.9);
    expect(image).toMatchObject({ width: 4000, fitted: "quality" });
    expect(image.blob.size).toBeLessThanOrEqual(MAX_UPLOAD_BYTES);
  });

  it("then makes the photo smaller, in the same shape", async () => {
    bytesPerPixel = 1;
    const image = await prepareImage(file(), 4096, 0.9);
    expect(image.fitted).toBe("size");
    expect(image.width).toBeLessThan(4000);
    expect(image.width / image.height).toBeCloseTo(4 / 3, 2);
    expect(image.blob.size).toBeLessThanOrEqual(MAX_UPLOAD_BYTES);
  });

  it("saves a JPEG where the browser cannot make a WebP", async () => {
    webp = false;
    expect((await prepareImage(file(), 2048)).type).toBe("image/jpeg");
  });
});

describe("uploadedWithin", () => {
  beforeEach(() => {
    vi.mocked(api).mockClear();
    vi.stubGlobal("fetch", async () => ({ blob: async () => sized(1000, "image/webp") }));
  });

  it("keeps a photo that is small enough", async () => {
    photo = { width: 900, height: 1200 };
    expect(await uploadedWithin("https://shop.test/a.webp", 1200)).toBe("https://shop.test/a.webp");
    expect(api).not.toHaveBeenCalled();
  });

  it("uploads a smaller copy of a bigger one", async () => {
    expect(await uploadedWithin("https://shop.test/a.webp", 1200)).toBe("https://shop.test/smaller.webp");
    expect(api).toHaveBeenCalledOnce();
  });
});

describe("preparedFromBlob", () => {
  it("takes the editor's picture as it is", async () => {
    const blob = sized(1000, "image/webp");
    const image = await preparedFromBlob(blob, 3072, 2304);
    expect(image.blob).toBe(blob);
    expect(image).toMatchObject({ width: 3072, height: 2304 });
    expect(image.fitted).toBeUndefined();
  });

  it("makes one over the upload limit again, and says so", async () => {
    const image = await preparedFromBlob(sized(MAX_UPLOAD_BYTES + 1, "image/png"), 4000, 3000);
    expect(image).toMatchObject({ width: 4000, height: 3000, fitted: "quality" });
    expect(image.blob.size).toBeLessThanOrEqual(MAX_UPLOAD_BYTES);
  });
});

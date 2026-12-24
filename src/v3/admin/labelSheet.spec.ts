import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import sharp from "sharp";
import { readBarcodes, setZXingModuleOverrides } from "zxing-wasm/reader";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderSheets, type StickerLabel } from "./labelSheet";
import { SITE_QR } from "./siteQr";

const MASCOT = "/assets/mascot/line-head.png";
const tag: StickerLabel = {
  name: "Hatsune Miku Racing Ver. 2026 Nendoroid with a very long product name",
  series: null,
  code: "SH-7K2QX9",
  barcode: "SH-7K2QX9",
  price: "$49.99",
  handle: "@spinhobby",
};

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** What was drawn on the tag: solid boxes (the bars) and pictures, by address. */
let bars: Box[];
let pictures: ({ src: string } & Box)[];

beforeAll(async () => {
  const wasm = createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm");
  setZXingModuleOverrides({ wasmBinary: new Uint8Array(await readFile(wasm)).buffer });
});

beforeEach(() => {
  bars = [];
  pictures = [];
  // jsdom has no canvas and loads no pictures: note the boxes and pictures drawn, and give text a plausible width
  const drawing = {
    fillStyle: "",
    font: "",
    fillRect(this: { fillStyle: string }, x: number, y: number, width: number, height: number) {
      if (this.fillStyle === "#000000") bars.push({ x, y, width, height });
    },
    drawImage: (img: { src: string }, x: number, y: number, width: number, height: number) =>
      pictures.push({ src: img.src, x, y, width, height }),
    measureText(this: { font: string }, text: string) {
      return { width: text.length * 0.55 * Number(/(\d+)px/.exec(this.font)?.[1]) };
    },
  };
  const ctx = new Proxy(drawing, { get: (target, key) => Reflect.get(target, key) ?? (() => undefined) });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as RenderingContext);
  vi.stubGlobal(
    "Image",
    class {
      onload = () => undefined;
      address = "";
      get src() {
        return this.address;
      }
      set src(address: string) {
        this.address = address;
        queueMicrotask(() => this.onload());
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

/** What a scanner reads on the tag, from its bars and QR code painted as they were placed. */
async function scan(canvas: HTMLCanvasElement) {
  const rects = bars.map((b) => `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}"/>`).join("");
  const codes = pictures.filter((p) => p.src === SITE_QR.picture);
  const layers = await Promise.all(
    codes.map(async (p) => ({
      input: await sharp(await readFile(`public${p.src}`))
        .resize(p.width, p.height)
        .png()
        .toBuffer(),
      left: p.x,
      top: p.y,
    })),
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}"><path fill="#fff" d="M0 0h${canvas.width}v${canvas.height}H0z"/>${rects}</svg>`;
  const png = await sharp(Buffer.from(svg)).composite(layers).png().toBuffer();
  const found = await readBarcodes(new Uint8Array(png), { formats: ["QRCode", "Code128"] });
  return found.map((code) => code.text).sort();
}

describe("price tags with the QR code to the website", () => {
  it("has none unless it is asked for", async () => {
    const [canvas] = await renderSheets([tag], "tag");
    expect(pictures.map((p) => p.src)).toEqual([MASCOT]);
    expect(await scan(canvas)).toEqual([tag.code]);
  });

  it("scans, and so does the barcode", async () => {
    const [canvas] = await renderSheets([{ ...tag, siteQr: true }], "tag");
    expect(await scan(canvas)).toEqual([tag.code, SITE_QR.url]);
  });

  it("leaves the barcode exactly as it is without the QR code", async () => {
    await renderSheets([tag], "tag");
    const without = bars;
    bars = [];
    await renderSheets([{ ...tag, siteQr: true }], "tag");
    expect(bars).toEqual(without);
  });

  it("is on the tag whole, in place of the mascot, with squares of a whole number of pixels", async () => {
    const [canvas] = await renderSheets([{ ...tag, siteQr: true }], "tag");
    expect(pictures.map((p) => p.src)).toEqual([SITE_QR.picture]);
    const [qr] = pictures;
    expect(qr.width).toBe(qr.height);
    expect(qr.width % SITE_QR.modules).toBe(0);
    expect(qr.x).toBeGreaterThanOrEqual(0);
    expect(qr.y + qr.height).toBeLessThanOrEqual(canvas.height);
  });

  it("is only on the tags that ask for it", async () => {
    await renderSheets([tag, { ...tag, siteQr: true }], "tag");
    expect(pictures.map((p) => p.src)).toEqual([MASCOT, SITE_QR.picture]);
  });
});

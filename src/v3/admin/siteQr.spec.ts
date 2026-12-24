// @vitest-environment node
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import sharp from "sharp";
import { readBarcodes, setZXingModuleOverrides } from "zxing-wasm/reader";
import { beforeAll, describe, expect, it } from "vitest";
import { SITE_QR } from "./siteQr";

const publicFile = (path: string) => readFile(`public${path}`);

beforeAll(async () => {
  const wasm = createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm");
  setZXingModuleOverrides({ wasmBinary: new Uint8Array(await readFile(wasm)).buffer });
});

/** What a scanner reads in this picture. */
async function scan(svg: Buffer) {
  const found = await readBarcodes(new Uint8Array(await sharp(svg).png().toBuffer()), { formats: ["QRCode"] });
  return found.map((code) => code.text);
}

describe("the QR code to the website", () => {
  it("opens the shop's own site, with a campaign tag", () => {
    const url = new URL(SITE_QR.url);
    expect(url.origin).toBe("https://spinhobby.com");
    expect(url.searchParams.get("utm_source")).toBeTruthy();
    expect(url.searchParams.get("utm_campaign")).toBeTruthy();
  });

  it.each([SITE_QR.picture, SITE_QR.sign])("%s holds exactly that address (after changing it: npm run qr)", async (path) => {
    expect(await scan(await publicFile(path))).toEqual([SITE_QR.url]);
  });

  it("has the size in squares the price tag is laid out for", async () => {
    expect(String(await publicFile(SITE_QR.picture))).toContain(`viewBox="0 0 ${SITE_QR.modules} ${SITE_QR.modules}"`);
  });
});

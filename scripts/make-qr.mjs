// Draws the QR codes to the shop's website in public/QR: the code alone and a Letter-size booth sign with the same code.
//
// Run after the address changes (src/v3/admin/siteQr.ts): `npm run qr`. The files it writes are committed, so the build and CI never run
// this script; src/v3/admin/siteQr.spec.ts reads them back and fails when they and the address differ.
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setZXingModuleOverrides, writeBarcode } from "zxing-wasm/writer";
import { SITE_QR } from "../src/v3/admin/siteQr.ts";

const PUBLIC = join(dirname(dirname(fileURLToPath(import.meta.url))), "public");
const QUIET = 4; // blank squares the QR standard asks for on each side
const NAVY = "#1D2A53"; // --primary, src/components/styles/tokens.scss

// the installed WebAssembly file, not the CDN the package would fetch it from
setZXingModuleOverrides({ wasmBinary: await readFile(fileURLToPath(import.meta.resolve("zxing-wasm/writer/zxing_writer.wasm"))) });

const { symbol, error } = await writeBarcode(SITE_QR.url, { format: "QRCode", options: "ecLevel=M" });
if (error) throw new Error(error);
const modules = symbol.width + 2 * QUIET;
if (modules !== SITE_QR.modules) throw new Error(`The code is now ${modules} squares wide: set SITE_QR.modules to that and run this again`);

// one unit per square; each run of black squares in a row is one rectangle
let path = "";
for (let y = 0; y < symbol.height; y++) {
  const row = Array.from(symbol.data.subarray(y * symbol.width, (y + 1) * symbol.width), (value) => (value === 0 ? "1" : "0")).join("");
  for (const run of row.matchAll(/1+/g)) path += `M${run.index + QUIET} ${y + QUIET}h${run[0].length}v1h-${run[0].length}z`;
}
const title = "QR code to spinhobby.com";
const desc = SITE_QR.url.replaceAll("&", "&amp;");

await writeFile(
  join(PUBLIC, SITE_QR.picture),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${modules * 8}" height="${modules * 8}" viewBox="0 0 ${modules} ${modules}" shape-rendering="crispEdges">
<title>${title}</title>
<desc>${desc}</desc>
<path fill="#fff" d="M0 0h${modules}v${modules}h-${modules}z"/>
<path d="${path}"/>
</svg>
`,
);

const scale = 16;
await writeFile(
  join(PUBLIC, SITE_QR.sign),
  `<svg xmlns="http://www.w3.org/2000/svg" width="8.5in" height="11in" viewBox="0 0 850 1100">
<title>Booth sign: ${title}</title>
<desc>${desc}</desc>
<path fill="#fff" d="M0 0h850v1100h-850z"/>
<g fill="${NAVY}" font-family="'Plus Jakarta Sans', system-ui, 'Helvetica Neue', Arial, sans-serif" text-anchor="middle">
<text x="425" y="160" font-size="58" font-weight="800">Shop Spin Hobby online</text>
<text x="425" y="225" font-size="36" font-weight="500">Scan with your phone’s camera</text>
<text x="425" y="1000" font-size="72" font-weight="800">spinhobby.com</text>
</g>
<path transform="translate(${(850 - modules * scale) / 2} 250) scale(${scale})" shape-rendering="crispEdges" d="${path}"/>
</svg>
`,
);

console.log(`Wrote ${SITE_QR.picture} and ${SITE_QR.sign} for ${SITE_QR.url}`);

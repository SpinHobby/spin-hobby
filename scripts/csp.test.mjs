// Tests for scripts/csp.mjs, the Content-Security-Policy the build adds to _headers. Run with `npm run test:csp`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiOrigin, buildPolicy, ENFORCE, headerName, inlineHashes, MODEL_HOSTS, SOURCES, withPolicy } from "./csp.mjs";

const hash = (s) => `'sha256-${createHash("sha256").update(s, "utf8").digest("base64")}'`;

test("an inline script and an inline event handler are allowed by their exact hash, data blocks and files are not hashed", () => {
  const html = `<head><script>
  document.documentElement.dataset.theme = "dark";
</script><script type="application/ld+json">{"@type":"OnlineStore"}</script><script type="module" src="/assets/build/index.js"></script>
<link rel="preload" href="https://fonts.googleapis.com/css" onload="this.onload = null; this.rel = &#39;stylesheet&#39;;" /></head>`;
  const { scripts, handlers } = inlineHashes(html);
  assert.deepEqual([...scripts], [hash(`\n  document.documentElement.dataset.theme = "dark";\n`)]);
  assert.deepEqual([...handlers], [hash("this.onload = null; this.rel = 'stylesheet';")]);
});

test("Windows line endings hash as the browser reads them (LF)", () => {
  const { scripts } = inlineHashes("<script>\r\n  var a = 1;\r\n</script>");
  assert.deepEqual([...scripts], [hash("\n  var a = 1;\n")]);
});

test("text inside a script is never mistaken for an event handler", () => {
  const { handlers } = inlineHashes(`<script>var s = '<img onerror="x()">';</script>`);
  assert.equal(handlers.size, 0);
});

test("the policy names the API, reports to it, and allows only the hashed inline code", () => {
  const policy = buildPolicy({ api: "https://api.spinhobby.com", hashes: { scripts: new Set(["'sha256-a'"]), handlers: new Set() } });
  const script = policy.split("; ").find((d) => d.startsWith("script-src "));
  assert.ok(script.includes("'sha256-a'"));
  assert.ok(!script.includes("'unsafe-inline'"), "inline scripts must not be allowed wholesale");
  assert.ok(!/'unsafe-eval'/.test(script), "eval must not be allowed");
  assert.ok(!script.includes("'unsafe-hashes'"), "no handler, so no 'unsafe-hashes'");
  assert.ok(policy.includes("connect-src 'self' https://api.spinhobby.com "));
  assert.ok(policy.endsWith("report-uri https://api.spinhobby.com/csp-reports"));
  assert.ok(policy.includes("object-src 'none'"));
  assert.ok(policy.includes("base-uri 'self'"));
});

test("every allowed source says why", () => {
  for (const [directive, sources] of Object.entries(SOURCES))
    for (const [source, why] of sources) assert.ok(why && why.length > 10, `${directive} ${source} needs a reason`);
});

test("report-only until ENFORCE is switched on", () => {
  assert.equal(ENFORCE, false);
  assert.equal(headerName(false), "Content-Security-Policy-Report-Only");
  assert.equal(headerName(true), "Content-Security-Policy");
});

test("the policy joins the headers already in _headers (staging's noindex) and replaces an older copy of itself", () => {
  const staging = "/*\n  X-Robots-Tag: noindex, nofollow\n";
  const once = withPolicy(staging, "Content-Security-Policy-Report-Only", "default-src 'self'");
  assert.equal(once, "/*\n  Content-Security-Policy-Report-Only: default-src 'self'\n  X-Robots-Tag: noindex, nofollow\n");
  assert.equal(withPolicy(once, "Content-Security-Policy-Report-Only", "default-src 'self'"), once);
  assert.equal(withPolicy("", "Content-Security-Policy", "x"), "/*\n  Content-Security-Policy: x\n");
});

const directive = (policy, name) =>
  policy
    .split("; ")
    .find((d) => d.startsWith(`${name} `))
    .split(" ")
    .slice(1);
const policy = () => buildPolicy({ api: "https://api.spinhobby.com", hashes: { scripts: new Set(), handlers: new Set() } });

test("3D model files can be downloaded once the policy is enforced: the model host is in connect-src", () => {
  assert.ok(MODEL_HOSTS.length > 0, "name where the shop keeps its .glb files");
  const connect = directive(policy(), "connect-src");
  for (const host of MODEL_HOSTS) assert.ok(connect.includes(host), `connect-src must allow ${host}`);
  assert.ok(connect.includes("https://*.supabase.co"), "the shop's Supabase Storage holds its models");
});

test("a 3D model keeps its surface pictures once the policy is enforced: the viewer fetches them from blob: addresses", () => {
  assert.ok(directive(policy(), "connect-src").includes("blob:"));
  for (const name of ["default-src", "script-src"]) assert.ok(!directive(policy(), name).includes("blob:"), `${name} must not allow blob:`);
});

test("the home page playlist can fetch its track titles from YouTube's oEmbed", () => {
  assert.ok(directive(policy(), "connect-src").includes("https://www.youtube.com"));
});

test("frame-ancestors is sent only in the enforced policy (browsers ignore it in report-only; netlify.toml enforces it)", () => {
  const hashes = { scripts: new Set(), handlers: new Set() };
  const api = "https://api.spinhobby.com";
  assert.ok(!buildPolicy({ api, hashes, enforce: false }).includes("frame-ancestors"));
  assert.ok(buildPolicy({ api, hashes, enforce: true }).includes("frame-ancestors 'self'"));
});

test("Square's card form may load from any of Square's CDN hosts (live and sandbox), as Square lists them", () => {
  for (const name of ["script-src", "style-src", "connect-src", "frame-src"])
    assert.ok(directive(policy(), name).includes("https://*.squarecdn.com"), `${name} must allow https://*.squarecdn.com`);
});

test("the API address is read like Vite reads it: .env.production.local counts, and the environment wins", () => {
  const dir = mkdtempSync(join(tmpdir(), "csp-env-"));
  const cwd = process.cwd();
  const saved = process.env.VITE_API_URL;
  try {
    writeFileSync(join(dir, ".env.production.local"), "VITE_API_URL=https://x.example/api\n");
    process.chdir(dir);
    delete process.env.VITE_API_URL;
    assert.equal(apiOrigin(), "https://x.example");
    process.env.VITE_API_URL = "https://api-staging.example";
    assert.equal(apiOrigin(), "https://api-staging.example");
  } finally {
    process.chdir(cwd);
    if (saved === undefined) delete process.env.VITE_API_URL;
    else process.env.VITE_API_URL = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});

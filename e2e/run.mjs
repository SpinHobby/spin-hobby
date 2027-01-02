// npm run test:browser:shop -- --api ../spin-hobby-server [Playwright's own options, e.g. --project iphone-webkit -g "US order"]
//
// Starts a whole local shop and runs the browser tests against it, then stops what it started:
//   - the API from the given folder (`npm run dev:local` there: an in-memory database, the sample catalogue, simulated payments)
//   - this website, built as production builds it (production's flags), and once more with staging's flags for the smoke set
// Every port is a free one, so a shop you already have running is left alone. No key, no real payment, no email.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";

const HOST = "127.0.0.1";
const root = resolve(import.meta.dirname, "..");
const work = join(import.meta.dirname, ".work");
const say = (text) => console.log(`[browser tests] ${text}`);

const args = process.argv.slice(2);
const at = args.indexOf("--api");
const apiFolder = at >= 0 ? args.splice(at, 2)[1] : process.env.SPIN_HOBBY_SERVER;
if (!apiFolder) stopWith("Say where the API is: npm run test:browser:shop -- --api ../spin-hobby-server");
const api = resolve(apiFolder);
if (!existsSync(join(api, "scripts", "dev-local.mjs"))) stopWith(`${api} is not a spin-hobby-server folder.`);
if (!existsSync(join(api, "node_modules"))) stopWith(`Run npm ci in ${api} first.`);
// dev:local reads .env: its keys or its own database must not come into a run that places orders and changes stock
if (existsSync(join(api, ".env")))
  stopWith(
    `${api} has a .env file, whose keys or database this run could use. Give it a copy without one (git worktree add, then npm ci).`,
  );

function stopWith(message) {
  console.error(message);
  process.exit(2);
}

/** `n` ports nobody is using, all held open until the last is found so that no two are the same. */
async function freePorts(n) {
  const probes = [];
  for (let i = 0; i < n; i++) {
    const probe = createServer();
    await new Promise((done, failed) => probe.once("error", failed).listen(0, HOST, done));
    probes.push(probe);
  }
  const ports = probes.map((p) => p.address().port);
  await Promise.all(probes.map((p) => new Promise((done) => p.close(done))));
  return ports;
}

/** Only what a program needs to run: no key or database address from this shell reaches the shop. */
const KEEP =
  /^(path|pathext|home|user|userprofile|username|homedrive|homepath|appdata|localappdata|programdata|temp|tmp|tmpdir|systemroot|windir|comspec|lang|lc_all|shell|ci)$/i;
const plainEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => KEEP.test(name)));

const started = [];
function start(name, cwd, command, env) {
  const log = join(work, `${name}.log`);
  const out = openSync(log, "w");
  // its own process group elsewhere than on Windows, so stopping it also stops what it started
  const child = spawn(process.execPath, command, {
    cwd,
    env: { ...plainEnv, ...env },
    stdio: ["ignore", out, out],
    detached: process.platform !== "win32",
    windowsHide: true,
  });
  const it = { name, child, log, ended: false };
  child.on("exit", () => (it.ended = true));
  started.push(it);
  return it;
}
function stopAll() {
  for (const { child, ended } of started.splice(0)) {
    if (ended) continue;
    try {
      if (process.platform === "win32")
        spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      else process.kill(-child.pid, "SIGTERM");
    } catch {
      // already gone
    }
  }
}
process.on("exit", stopAll);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(130));

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const answers = (url) =>
  fetch(url, { signal: AbortSignal.timeout(5000) }).then(
    (r) => r.ok,
    () => false,
  );
/** Waits until the address has answered every second for `steady` seconds (the API's watcher can restart it once just after it starts). */
async function ready(it, url, { steady = 1, within = 300 } = {}) {
  const until = Date.now() + within * 1000;
  for (let inARow = 0; inARow < steady; await wait(1000)) {
    if (it.ended || Date.now() > until) {
      console.error(readFileSync(it.log, "utf8").split("\n").slice(-40).join("\n"));
      throw new Error(`The ${it.name} did not start; its last lines are above (${it.log}).`);
    }
    inARow = (await answers(url)) ? inARow + 1 : 0;
  }
}

const vite = join(root, "node_modules", "vite", "bin", "vite.js");
function build(name, apiUrl, env) {
  const outDir = join(work, name);
  say(`building the website with ${name}'s flags`);
  const built = spawnSync(process.execPath, [vite, "build", "--outDir", outDir, "--emptyOutDir", "--logLevel", "warn"], {
    cwd: root,
    env: { ...plainEnv, VITE_API_URL: apiUrl, ...env },
    stdio: "inherit",
  });
  if (built.status !== 0) throw new Error(`The website did not build with ${name}'s flags.`);
  return outDir;
}
async function serve(name, outDir) {
  const [port] = await freePorts(1);
  const it = start(`website-${name}`, root, [vite, "preview", "--host", HOST, "--port", String(port), "--strictPort", "--outDir", outDir]);
  const url = `http://${HOST}:${port}`;
  await ready(it, url, { within: 60 });
  return url;
}

try {
  mkdirSync(work, { recursive: true });
  const [apiPort, dbPort, mailPort] = await freePorts(3);
  const apiUrl = `http://${HOST}:${apiPort}`;
  say(`starting the API from ${api}`);
  const apiRun = start("api", api, [join(api, "scripts", "dev-local.mjs")], {
    PORT: String(apiPort),
    DEV_DB_PORT: String(dbPort),
    MAILPIT_PORT: String(mailPort),
    DEV_SYNC_SQUARE: "false",
    DEV_SQUARE_PAYMENTS: "false",
    // many shoppers from one address within a minute
    THROTTLE_DISABLED: "true",
    // dev:local switches these on; the live shop has them off
    HOME_COUNTS: "off",
    SALE_EVENTS: "off",
    FINDS_BLOCKS: "off",
    WISHLIST_NOTES: "off",
    REWARDS: "off",
    SHOP_ASSISTANT: "off",
  });
  const production = build("production", apiUrl, {});
  const staging = build("staging", apiUrl, { VITE_APP_ENV: "staging" });
  say("waiting for the API (it builds first: a minute or two, much longer on a busy computer)");
  await ready(apiRun, `${apiUrl}/health/live`, { steady: 12, within: 900 });
  const config = await fetch(`${apiUrl}/checkout/config`).then((r) => r.json());
  if (config.provider !== "test") throw new Error(`The API offers ${config.provider} payments, not the simulated ones: stopped.`);
  const web = await serve("production", production);
  const webStaging = await serve("staging", staging);
  say(`website ${web} (staging's flags: ${webStaging}), API ${apiUrl}`);

  const playwright = join(root, "node_modules", "@playwright", "test", "cli.js");
  const run = spawn(process.execPath, [playwright, "test", "-c", "e2e", ...args], {
    cwd: root,
    env: { ...process.env, BROWSER_TEST_WEB: web, BROWSER_TEST_API: apiUrl, BROWSER_TEST_WEB_STAGING: webStaging },
    stdio: "inherit",
  });
  process.exitCode = await new Promise((done) => run.on("exit", (code) => done(code ?? 1)));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
stopAll();

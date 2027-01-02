import { defineConfig, devices } from "@playwright/test";
import { apiAddress, stagingWebAddress, webAddress } from "./addresses";

const CI = !!process.env.CI;
// both are checked here, so a wrong address stops the run before any browser opens
const baseURL = webAddress();
apiAddress();
const staging = stagingWebAddress();

export default defineConfig({
  testDir: "./specs",
  outputDir: "./.work/results",
  // Every spec makes its own product and its own buyer, so they can run side by side.
  fullyParallel: true,
  workers: CI ? 2 : 4,
  forbidOnly: CI,
  // One more try on CI's slower machines; the report still names a spec that needed it ("flaky").
  retries: CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [["list"], ["html", { outputFolder: "./.work/report", open: "never" }]],
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure", locale: "en-CA", timezoneId: "America/Edmonton" },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    // Safari's engine with an iPhone's size, touch and name; not Safari itself, and not a real phone
    { name: "iphone-webkit", use: { ...devices["iPhone 13"], viewport: { width: 390, height: 664 } } },
    { name: "android-chromium", use: { ...devices["Galaxy S8"], viewport: { width: 360, height: 740 } } },
    { name: "desktop-firefox", use: { ...devices["Desktop Firefox"], viewport: { width: 1280, height: 800 } } },
    ...(staging
      ? [
          {
            name: "staging-flags",
            grep: /@smoke/,
            use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, baseURL: staging },
          },
        ]
      : []),
  ],
});

import { expect, test as base, type Page } from "@playwright/test";
import { isLocalHost } from "./addresses";
import { Shop } from "./shop";

/** Stands in for a picture from another site (the sample products' portraits), so a run never depends on one. */
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#9ab"/></svg>';
/** The real shop's servers: a website built for them instead of the local API must never be tested. */
const REAL_SHOP = /(^|\.)(spinhobby\.(com|ca)|onrender\.com|netlify\.app)$/;

/**
 * The suite's own `test`. Every spec gets a `shop` (shop.ts), runs with nothing but this computer reachable, and fails when a page threw
 * an error nobody caught, showed the "Something went wrong" screen, asked the real shop for anything, or ended wider than its screen.
 */
export const test = base.extend<{ watched: void }, { shop: Shop }>({
  shop: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads what a fixture needs from this pattern
    async ({}, run) => {
      await run(new Shop());
    },
    { scope: "worker" },
  ],
  watched: [
    async ({ context, page }, run) => {
      const problems: string[] = [];
      context.on("weberror", (e) => problems.push(`Uncaught error on ${e.page()?.url() ?? "a page"}: ${e.error().stack ?? e.error()}`));
      await context.route(
        (url) => /^https?:$/.test(url.protocol) && !isLocalHost(url.hostname),
        (route) => {
          const { hostname, href } = new URL(route.request().url());
          if (REAL_SHOP.test(hostname)) problems.push(`The page asked the real shop: ${href}`);
          return route.request().resourceType() === "image"
            ? route.fulfill({ contentType: "image/svg+xml", body: PICTURE })
            : route.abort();
        },
      );
      // A page that glides to a button is still moving when WebKit's click lands, where a person waits for it to stop: it jumps instead.
      await context.addInitScript(() => {
        const still = new CSSStyleSheet();
        still.replaceSync("html { scroll-behavior: auto !important; }");
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, still];
      });
      await run();
      if (!page.isClosed() && /^http/.test(page.url())) {
        await expect.soft(page.getByRole("heading", { name: "Something went wrong on our side" })).toHaveCount(0);
        await expectFits(page);
      }
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

/** The page is no wider than the screen it is on: nothing sticks out to the right, so a phone never scrolls sideways. */
export async function expectFits(page: Page) {
  const width = page.viewportSize()!.width;
  await expect
    .poll(
      () =>
        page.evaluate((screen) => {
          const wide = document.documentElement.scrollWidth;
          if (wide <= screen) return "fits";
          const past = [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > screen + 1).slice(0, 5);
          const names = past.map((e) => `${e.tagName.toLowerCase()}.${e.getAttribute("class") ?? ""}`).join(", ");
          return `${location.pathname} is ${wide}px wide on a ${screen}px screen; past the edge: ${names}`;
        }, width),
      { message: "the page fits its screen", timeout: 5_000 },
    )
    .toBe("fits");
}

export { expect };

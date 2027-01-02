import { addToCart, openCart, openProduct } from "../pages";
import { expect, expectFits, test } from "../test";

test("the home page loads with products", { tag: "@smoke" }, async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Spin Hobby/);
  const products = page.locator('#shop a[href^="/product/"]');
  await expect(products.first()).toBeVisible();
  expect(await products.count()).toBeGreaterThan(5);
  await expectFits(page);
});

test("search finds a product", { tag: "@smoke" }, async ({ page, shop }) => {
  const product = await shop.product();
  await page.goto("/");
  const box = page.getByRole("search").locator("input");
  await box.fill(product.word);
  await box.press("Enter");
  await expect(page).toHaveURL(new RegExp(`[?&]q=${product.word}`));
  const found = page.locator("#shop").getByRole("link", { name: product.name }).first();
  await expect(found).toBeVisible();
  await expect(page.locator("#shop-title")).toContainText("1 item");
  await expectFits(page);
  await found.click();
  await expect(page.getByRole("heading", { level: 1, name: product.name })).toBeVisible();
});

test("a product is added to the cart, its quantity changed, and taken out", { tag: "@smoke" }, async ({ page, shop }) => {
  const product = await shop.product({ stock: 3 });
  await addToCart(page, product);
  const cart = await openCart(page, 1);
  await expect(cart.getByText(product.name)).toBeVisible();
  const quantity = cart.getByLabel(`Quantity for ${product.name}`);
  const subtotal = cart.locator(".sf-cart-foot__row");
  await expect(subtotal).toContainText("$20.00");

  await quantity.getByRole("button", { name: "Increase" }).click();
  await expect(quantity).toContainText("2");
  await expect(subtotal).toContainText("$40.00");
  await quantity.getByRole("button", { name: "Increase" }).click();
  await expect(subtotal).toContainText("$60.00");
  // three in stock: no fourth
  await expect(quantity.getByRole("button", { name: "Increase" })).toBeDisabled();
  await expectFits(page);

  // the cart is still there after a reload
  await page.reload();
  await openCart(page, 3);
  for (const left of ["$40.00", "$20.00"]) {
    await quantity.getByRole("button", { name: "Decrease" }).click();
    await expect(subtotal).toContainText(left);
  }
  await quantity.getByRole("button", { name: "Decrease" }).click();
  await expect(cart.getByText("Your cart is empty")).toBeVisible();
  await cart.getByRole("button", { name: "Close cart" }).click();
  await expect(page.getByRole("button", { name: "Cart 0 items" })).toBeVisible();
});

test("a sold-out product cannot be added", async ({ page, shop }) => {
  await openProduct(page, await shop.product({ stock: 0 }));
  await expect(page.getByText("Sold out.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Add to cart ·|Buy now/ })).toHaveCount(0);
});

test("a product opened by its short link stays where the shopper scrolled while it loaded", async ({ page, shop }) => {
  const product = await shop.product();
  let arrive = () => {};
  const held = new Promise<void>((done) => (arrive = done));
  // the product's own answer waits until the page has been scrolled
  await page.route(`**/square/catalog/${product.id}`, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto(product.path);
  await expect(page.getByRole("contentinfo")).toBeAttached();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const before = window.scrollY; // still there at the next look: the page has done its own first scroll
        window.scrollTo(0, 150);
        return before;
      }),
    )
    .toBe(150);
  arrive();
  await expect(page.getByRole("heading", { level: 1, name: product.name })).toBeVisible();
  // the address becomes the product's full one, and the page is still where it was
  await expect(page).toHaveURL(new RegExp(`${product.path}/.+`));
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(150);
});

test("Back from a product returns to the same place on the home page", async ({ page }) => {
  await page.goto("/");
  // a product well down the page, in the shop's own list
  const card = page.locator('#shop a[href^="/product/"]:visible').nth(12);
  await card.scrollIntoViewIfNeeded();
  const href = (await card.getAttribute("href"))!;
  const same = page.locator(`#shop a[href="${href}"]:visible`).first();
  const top = async () => Math.round((await same.boundingBox())?.y ?? -9999);
  const settled = async () => {
    // the page has stopped moving: two looks in a row agree
    let last = await top();
    await expect
      .poll(async () => {
        const now = await top();
        const still = now === last;
        last = now;
        return still;
      })
      .toBe(true);
    return last;
  };
  const before = await settled();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);

  await same.click();
  await expect(page).toHaveURL(new RegExp(`${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(page.locator("main h1")).toBeVisible();
  await page.goBack();

  await expect(same).toBeInViewport();
  await expect.poll(async () => Math.abs((await top()) - before), { message: "px from where it was" }).toBeLessThanOrEqual(24);
  expect(Math.abs((await settled()) - before)).toBeLessThanOrEqual(24);
});

test("a fresh link to /#events lands on the events block", async ({ page }) => {
  await page.goto("/#events");
  const title = page.locator("#events-title");
  await expect(title).toBeInViewport();
  // and it stays there once the rows above it have arrived
  await expect(page.locator('#shop a[href^="/product/"]').first()).toBeAttached();
  await page.waitForLoadState("networkidle");
  await expect(title).toBeInViewport();
});

test("a link to /#events keeps its place when the rows above it arrive late", async ({ page }) => {
  let arrive = () => {};
  const held = new Promise<void>((done) => (arrive = done));
  // the home page's rows come only once the events block has been on screen, still, for a while
  await page.route("**/homepage", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/#events");
  const title = page.locator("#events-title");
  await expect(title).toBeInViewport();
  const waiting = page.locator(".sf-home-wait");
  await expect(waiting).toBeAttached();
  // longer than the page keeps hold of a place when nothing changes (QUIET in placeHold.ts): the slow answer is what is tested here
  await title.evaluate(
    (el) =>
      new Promise<void>((done) => {
        let top = NaN;
        let since = 0;
        const look = (now: number) => {
          const is = el.getBoundingClientRect().top;
          if (is !== top) [top, since] = [is, now];
          if (now - since > 2000) done();
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
  );
  arrive();
  await expect(waiting).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await expect(title).toBeInViewport();
});

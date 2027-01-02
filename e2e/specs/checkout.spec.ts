import { ALBERTA, WASHINGTON, addToCart, applyCode, confirmed, expectTotalsOf, fillCheckout, goToCheckout, pay, payButton } from "../pages";
import { uniqueEmail } from "../shop";
import { expect, expectFits, test } from "../test";

test("a Canadian order, paid, with the totals it was quoted", { tag: "@smoke" }, async ({ page, shop }) => {
  const product = await shop.product();
  const email = uniqueEmail();
  await addToCart(page, product);
  await goToCheckout(page);
  await fillCheckout(page, email, ALBERTA);
  await expectFits(page);
  const { orderId, quote } = await pay(page);

  await expectTotalsOf(page, quote);
  expect(quote.subtotalCents).toBe(product.priceCents);
  // Alberta: 5% on the goods and the shipping
  expect(quote.taxCents).toBe(Math.round((quote.subtotalCents + quote.shippingCents) * 0.05));
  const order = page.locator(".co-confirm");
  await expect(order.getByText(product.name)).toBeVisible();
  await expect(order.getByText("Calgary AB T2P 0L4")).toBeVisible();
  await expectFits(page);
  expect((await shop.ordersOf(email)).map((o) => [o.id, o.status, o.total_cents])).toEqual([[orderId, "paid", quote.totalCents]]);

  // what was bought has left the cart
  await page.getByRole("link", { name: "Keep shopping" }).click();
  await expect(page.getByRole("button", { name: "Cart 0 items" })).toBeVisible();
});

test("a US order, paid, without Canadian tax and with the duties said", async ({ page, shop }) => {
  const product = await shop.product();
  await addToCart(page, product);
  await goToCheckout(page);
  await fillCheckout(page, uniqueEmail(), WASHINGTON);
  await expect(
    page
      .getByText(/doesn't include US import duties/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  const { quote } = await pay(page);

  await expectTotalsOf(page, quote);
  expect(quote.taxCents).toBe(0);
  await expect(page.locator(".co-confirm").getByText("Seattle WA 98109")).toBeVisible();
});

test("a discount code takes its share off", async ({ page, shop }) => {
  const product = await shop.product({ priceCents: 3000 });
  const code = await shop.code("percent", 10);
  await addToCart(page, product);
  await goToCheckout(page);
  await fillCheckout(page, uniqueEmail(), ALBERTA);
  await applyCode(page, code);
  const { quote } = await pay(page);

  expect(quote.discountCents).toBe(300);
  const totals = await expectTotalsOf(page, quote);
  expect(totals[`Discount (${code})`]).toBe(300);
});

test("a free-shipping code makes shipping free", async ({ page, shop }) => {
  const product = await shop.product();
  const code = await shop.code("shipping");
  await addToCart(page, product);
  await goToCheckout(page);
  await fillCheckout(page, uniqueEmail(), ALBERTA);
  await expect(payButton(page)).toBeEnabled();
  const before = await payButton(page).textContent();
  await applyCode(page, code);
  await expect(payButton(page)).not.toHaveText(before!);
  const { quote } = await pay(page);

  expect(quote.discountCents).toBe(0);
  expect(quote.shippingCents).toBe(0);
  const totals = await expectTotalsOf(page, quote);
  expect(totals).toHaveProperty(`Code (${code})`);
});

test("an item that sold out while it was in the cart says so and cannot be paid", async ({ page, shop }) => {
  const product = await shop.product({ stock: 1 });
  const email = uniqueEmail();
  await addToCart(page, product);
  await shop.setStock(product, 0);
  await goToCheckout(page);
  await fillCheckout(page, email, ALBERTA);

  const problem = page.getByRole("alert").filter({ hasText: `${product.name} is sold out.` });
  await expect(problem).toBeVisible();
  await expect(payButton(page)).toBeDisabled();
  await problem.getByRole("button", { name: "Update my cart" }).click();
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  expect(await shop.ordersOf(email)).toEqual([]);
});

test("an item that sells out as the shopper presses Pay is not charged", async ({ page, shop }) => {
  const product = await shop.product({ stock: 1 });
  const email = uniqueEmail();
  await addToCart(page, product);
  await goToCheckout(page);
  await fillCheckout(page, email, ALBERTA);
  await expect(payButton(page)).toBeEnabled();
  await shop.setStock(product, 0);
  await payButton(page).click();

  await expect(page.getByRole("alert").filter({ hasText: `${product.name} is sold out.` })).toBeVisible();
  await expect(payButton(page)).toBeDisabled();
  expect(await shop.ordersOf(email)).toEqual([]);
});

test("after a declined payment the shopper tries again and gets one order", async ({ page, shop, baseURL }) => {
  // The local test payment never declines, so the first one's answer is given here; the second goes through to the shop. One piece in
  // stock: the first try must not hold it against the second.
  const product = await shop.product({ stock: 1 });
  const email = uniqueEmail();
  let declined = 0;
  await page.route("**/checkout/test-payment", (route) => {
    if (route.request().method() !== "POST" || declined) return route.fallback();
    declined++;
    return route.fulfill({
      status: 402,
      headers: { "Access-Control-Allow-Origin": baseURL! },
      json: { success: false, error: "The card was declined. Try another card.", code: "PAYMENT_DECLINED" },
    });
  });
  await addToCart(page, product);
  await goToCheckout(page);
  await fillCheckout(page, email, ALBERTA);
  await expect(payButton(page)).toBeEnabled();
  await payButton(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "The card was declined." })).toBeVisible();
  expect(declined).toBe(1);

  await expect(payButton(page)).toBeEnabled();
  await payButton(page).click();
  const orderId = await confirmed(page);
  const orders = await shop.ordersOf(email);
  expect(orders.filter((o) => o.status !== "cancelled").map((o) => [o.id, o.status])).toEqual([[orderId, "paid"]]);
});

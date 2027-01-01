import type { Locator, Page } from "@playwright/test";
import type { Quote, TestProduct } from "./shop";
import { expect, expectFits } from "./test";

/* What a shopper does, step by step, as the specs share it. */

/** "$1,234.56 CAD" (or "−$5.00 CAD") in cents; "Free" is 0. */
export function cents(text: string): number {
  if (text.trim() === "Free") return 0;
  const m = /\$([\d,]+)\.(\d{2})/.exec(text);
  if (!m) throw new Error(`Not a price: "${text}"`);
  return Number(m[1].replaceAll(",", "")) * 100 + Number(m[2]);
}

export interface Address {
  country: "CA" | "US";
  firstName: string;
  lastName: string;
  address1: string;
  city: string;
  region: string;
  postal: string;
}
export const ALBERTA: Address = {
  country: "CA",
  firstName: "Browser",
  lastName: "Test",
  address1: "330 5 Ave SW",
  city: "Calgary",
  region: "AB",
  postal: "T2P 0L4",
};
export const WASHINGTON: Address = {
  country: "US",
  firstName: "Browser",
  lastName: "Test",
  address1: "400 Broad St",
  city: "Seattle",
  region: "WA",
  postal: "98109",
};

export const cartDrawer = (page: Page) => page.getByRole("dialog", { name: "Cart" });

export async function openProduct(page: Page, product: TestProduct) {
  await page.goto(product.path);
  await expect(page.getByRole("heading", { level: 1, name: product.name })).toBeVisible();
  await expectFits(page);
}

/** Opens the product's page and presses Add to cart there. */
export async function addToCart(page: Page, product: TestProduct) {
  await openProduct(page, product);
  await page.locator(".sf-pp__buyrow").getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("status").filter({ hasText: "In your cart" })).toBeVisible();
}

/**
 * Opens the cart from the header, which must say how many items it holds. On a phone the header's first row, with the cart in it, goes
 * up with the page: back to the top first. (Left to Playwright, WebKit would click while it is still bringing the row back.)
 */
export async function openCart(page: Page, items: number): Promise<Locator> {
  const button = page.getByRole("button", { name: `Cart ${items} ${items === 1 ? "item" : "items"}` });
  await expect(button).toBeAttached();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await button.click();
  await expect(cartDrawer(page)).toBeVisible();
  return cartDrawer(page);
}

/** From the product page to checkout, through the cart drawer. */
export async function goToCheckout(page: Page) {
  const cart = await openCart(page, 1);
  await cart.getByRole("link", { name: /Secure checkout/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Checkout" })).toBeVisible();
}

export const payButton = (page: Page) => page.getByRole("button", { name: /^Place order: / });

/** Fills in who and where to, and waits until the order can be paid. */
export async function fillCheckout(page: Page, email: string, to: Address) {
  const box = (name: string) => page.getByRole("textbox", { name, exact: true });
  await box("Email").fill(email);
  await page.getByRole("combobox", { name: "Country", exact: true }).selectOption(to.country);
  await box("First name").fill(to.firstName);
  await box("Last name").fill(to.lastName);
  await box("Address").fill(to.address1);
  await box("City").fill(to.city);
  await page.getByRole("combobox", { name: to.country === "CA" ? "Province" : "State", exact: true }).selectOption(to.region);
  await box(to.country === "CA" ? "Postal code" : "ZIP code").fill(to.postal);
}

/** The order summary: beside the form on a wide screen, folded away above it on a phone. */
export async function openSummary(page: Page): Promise<Locator> {
  const toggle = page.getByRole("button", { name: /^Show order summary/ });
  if (await toggle.isVisible()) await toggle.click();
  const summary = page.getByRole("complementary", { name: "Order summary" });
  await expect(summary.getByRole("heading", { name: "Order summary" })).toBeVisible();
  return summary;
}

export async function applyCode(page: Page, code: string) {
  const summary = await openSummary(page);
  await summary.getByRole("textbox", { name: "Discount code" }).fill(code);
  await summary.getByRole("button", { name: "Apply" }).click();
  await expect(summary.getByText(`✓ ${code}`)).toBeVisible();
}

const isPost = (path: string) => (r: { url(): string; request(): { method(): string } }) =>
  r.request().method() === "POST" && new URL(r.url()).pathname === path;

/**
 * Presses Pay and follows the order to its confirmation. The quote returned is the server's last word on the price, asked for by the
 * page between the press and the order.
 */
export async function pay(page: Page): Promise<{ orderId: number; quote: Quote }> {
  await expect(payButton(page)).toBeEnabled();
  const shown = cents((await payButton(page).textContent())!);
  const quoted = page.waitForResponse(isPost("/cart/quote"));
  await payButton(page).click();
  const quote = (await (await quoted).json()) as Quote;
  expect(shown, "the price on the Pay button").toBe(quote.totalCents);
  const orderId = await confirmed(page);
  return { orderId, quote };
}

/** Waits for the thank-you page; the order's number. */
export async function confirmed(page: Page): Promise<number> {
  const heading = page.getByRole("heading", { level: 1, name: /^Thank you! Order #\d+$/ });
  await expect(heading).toBeVisible();
  await expect(page).toHaveURL(/\/checkout\/success\?order=\d+$/);
  return Number(/#(\d+)/.exec((await heading.textContent())!)![1]);
}

/** The confirmation's money lines, as the buyer reads them: { Subtotal: 2000, Shipping: 899, ... }. */
export async function confirmedTotals(page: Page): Promise<Record<string, number>> {
  const rows = page.locator(".co-confirm .co-totals .co-row");
  await expect(rows.filter({ hasText: "Total paid" })).toBeVisible();
  const lines = await rows.evaluateAll((all) => all.map((row) => [...row.children].map((c) => c.textContent ?? "")));
  return Object.fromEntries(lines.map(([label, value]) => [label, value === "Free shipping" ? 0 : cents(value)]));
}

/** The confirmation says to the cent what the server quoted, and the quote itself adds up. */
export async function expectTotalsOf(page: Page, quote: Quote) {
  const totals = await confirmedTotals(page);
  expect(totals["Subtotal"]).toBe(quote.subtotalCents);
  expect(totals["Shipping"]).toBe(quote.shippingCents);
  expect(totals["Tax"]).toBe(quote.taxCents);
  expect(totals["Total paid"]).toBe(quote.totalCents);
  expect(quote.subtotalCents - quote.discountCents + quote.shippingCents + quote.taxCents).toBe(quote.totalCents);
  return totals;
}

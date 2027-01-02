import { ALBERTA, addToCart, fillCheckout, goToCheckout, pay } from "../pages";
import { LOCAL_PASSWORD, SHOPPER, STAFF, unique, uniqueEmail } from "../shop";
import { expect, expectFits, test } from "../test";

test("Order status finds the order just made", async ({ page, shop }) => {
  const product = await shop.product();
  const email = uniqueEmail();
  await addToCart(page, product);
  await goToCheckout(page);
  await fillCheckout(page, email, ALBERTA);
  const { orderId } = await pay(page);

  await page.getByRole("link", { name: "Order status" }).click();
  await expect(page).toHaveURL(new RegExp(`/order-status\\?order=${orderId}$`));
  await expect(page.getByLabel("Order number")).toHaveValue(String(orderId));
  await page.getByLabel("Email").fill("someone-else@example.com");
  await page.getByRole("button", { name: "Find my order" }).click();
  await expect(page.getByRole("alert")).toBeVisible(); // the number alone is not enough
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Find my order" }).click();
  const found = page.getByRole("region", { name: `Order #${orderId}` });
  await expect(found.getByText(product.name)).toBeVisible();
  await expectFits(page);
});

test("a shopper signs in and out", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Sign in" });
  await form.getByRole("textbox", { name: "Email" }).fill(SHOPPER);
  await form.getByLabel("Password", { exact: true }).fill("not-the-password");
  await form.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Password", { exact: true }).fill(LOCAL_PASSWORD);
  await form.getByRole("button", { name: "Sign in", exact: true }).click();

  const account = page.getByRole("button", { name: `Account: signed in as ${SHOPPER}` });
  await expect(account).toBeVisible();
  await page.reload();
  await expect(account).toBeVisible();
  await account.click();
  await expectFits(page);
  await page.getByRole("dialog", { name: "Your account" }).getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
});

test("staff open an order in Admin and mark it shipped", async ({ page, shop }) => {
  const { orderId, email } = await shop.paidOrder(await shop.product());
  const tracking = `TEST${unique().toUpperCase()}`;
  await page.goto("/admin#Orders");
  await page.getByRole("textbox", { name: "Email" }).fill(STAFF);
  await page.getByLabel("Password", { exact: true }).fill(LOCAL_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  // one step at a time, as a person would: the list has loaded, the search is typed, its answer is shown. The order is already in the
  // whole list, so a click before the answer can land while the rows are being replaced, and is lost.
  const row = page.getByText(`#${orderId}`, { exact: true });
  await expect(row).toBeVisible();
  const search = page.getByLabel("Search orders");
  await search.fill(email);
  await expect(search).toHaveValue(email);
  await expect(page.getByRole("button", { name: "All · 1", exact: true })).toBeVisible();
  await row.click();
  const order = page.getByRole("dialog", { name: `Order #${orderId}` });
  await expect(order.getByText(email)).toBeVisible();
  await expectFits(page);
  await order.getByLabel("Tracking number").fill(tracking);
  await order.getByRole("button", { name: "Mark shipped" }).click();
  await expect(page.locator(".sh-toast", { hasText: `Order #${orderId} marked shipped` })).toBeVisible();

  // and the buyer sees it
  await page.goto(`/order-status?order=${orderId}`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Find my order" }).click();
  await expect(page.getByRole("region", { name: `Order #${orderId}` }).getByText(tracking)).toBeVisible();
});

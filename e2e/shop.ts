import { randomUUID } from "node:crypto";
import { apiAddress } from "./addresses";

/*
 * The shop behind the pages, asked directly: each spec makes what it needs (a product, a code) and looks up what it did. The sign-ins are
 * the local ones `npm run dev:local` prints in the API's folder; they exist nowhere else.
 */

export const LOCAL_PASSWORD = "spinhobby";
export const OWNER = "owner@spinhobby.test";
export const STAFF = "staff@spinhobby.test";
/** A sample shopper with past orders (the API's src/modules/sample/accounts.ts). */
export const SHOPPER = "hana@spinhobby.test";

export interface TestProduct {
  id: string;
  variationId: string;
  name: string;
  /** A word only this product has, to search for. */
  word: string;
  priceCents: number;
  path: string;
}

export interface Quote {
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  lines: { variationId: string; quantity: number }[];
}

export interface AdminOrder {
  id: number;
  status: string;
  billing_email: string;
  total_cents: number;
}

/** Letters and digits nobody else in this run uses. */
export const unique = () => randomUUID().replaceAll("-", "").slice(0, 10);
export const uniqueEmail = () => `buyer-${unique()}@example.com`;

export class Shop {
  private token: string | null = null;

  async call<T>(
    path: string,
    { method = "GET", body, owner = false }: { method?: string; body?: object; owner?: boolean } = {},
  ): Promise<T> {
    if (owner) this.token ??= await this.signIn();
    const answer = await fetch(`${apiAddress()}${path}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(owner ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: body && JSON.stringify(body),
    });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${method} ${path} answered ${answer.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text) as T;
  }

  private async signIn() {
    const { accessToken } = await this.call<{ accessToken: string }>("/auth/login", {
      method: "POST",
      body: { email: OWNER, password: LOCAL_PASSWORD },
    });
    return accessToken;
  }

  /** A product of this spec's own. $20 and five of them unless told otherwise (under the free-shipping amount). */
  async product({ priceCents = 2000, stock = 5 }: { priceCents?: number; stock?: number } = {}): Promise<TestProduct> {
    const word = `zq${unique()}`;
    const name = `Browser Test Plush ${word}`;
    const { product } = await this.call<{ product: { id: string; variationId: string } }>("/admin/products", {
      method: "POST",
      owner: true,
      body: { name, priceCents, stockCount: stock },
    });
    return {
      id: product.id,
      variationId: product.variationId,
      name,
      word,
      priceCents,
      path: `/product/${product.id.toLowerCase()}`,
    };
  }

  async setStock(product: TestProduct, stockCount: number) {
    await this.call(`/admin/products/${product.id}/catalog`, { method: "PATCH", owner: true, body: { stockCount } });
  }

  /** A discount code of this spec's own. */
  async code(kind: "percent" | "shipping", value?: number) {
    const code = `T${unique()}`.toUpperCase();
    await this.call("/admin/discounts", { method: "POST", owner: true, body: { code, kind, value } });
    return code;
  }

  /** Every order placed with this email, as Admin > Orders finds them. */
  async ordersOf(email: string): Promise<AdminOrder[]> {
    const { items } = await this.call<{ items: AdminOrder[] }>(`/admin/orders?${new URLSearchParams({ q: email })}`, { owner: true });
    return items.filter((o) => o.billing_email === email);
  }

  /** A paid order made without a browser, for the specs about what comes after paying. */
  async paidOrder(product: TestProduct) {
    const email = uniqueEmail();
    const address = {
      firstName: "Browser",
      lastName: "Test",
      address1: "330 5 Ave SW",
      city: "Calgary",
      province: "AB",
      postalCode: "T2P 0L4",
      country: "CA",
    };
    const { orderId } = await this.call<{ orderId: number }>("/checkout/intent", {
      method: "POST",
      body: {
        quote: {
          items: [{ variationId: product.variationId, quantity: 1 }],
          shippingMethod: "standard",
          province: "AB",
          country: "CA",
          postalCode: "T2P 0L4",
        },
        email,
        shipping: address,
        billing: address,
      },
    });
    await this.call("/checkout/test-payment", { method: "POST", body: { orderId, email } });
    return { orderId, email };
  }
}

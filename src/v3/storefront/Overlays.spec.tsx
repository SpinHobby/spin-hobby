import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { storeFormat } from "../format";
import type { CartLine } from "./data";
import { CartDrawer } from "./Overlays";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const line = (name: string): CartLine => ({
  variationId: `v-${name}`,
  itemId: `i-${name}`,
  name: `${name} figure`,
  imageUrl: null,
  unitPriceCents: 5000,
  quantity: 1,
  isPreorder: false,
  maxPerCustomer: null,
});
const amount = storeFormat.freeShippingThresholdCents;

beforeEach(() => vi.mocked(api).mockResolvedValue({ items: [] }));
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.mocked(api).mockReset();
  storeFormat.freeShippingThresholdCents = amount;
});

const drawer = (lines: CartLine[]) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <CartDrawer
          lines={lines}
          subtotal={lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0)}
          currency="CAD"
          onQty={vi.fn()}
          onAdd={vi.fn()}
          onOpen={vi.fn()}
          onClose={vi.fn()}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );

describe("the cart drawer's free-shipping line", () => {
  it("says what is missing until the shop's amount is reached", () => {
    storeFormat.freeShippingThresholdCents = 7500;
    drawer([line("Rem")]);
    expect(document.querySelector(".sf-ship-meter")?.textContent).toContain("for free shipping");
  });

  it("is not there when the shop offers no free shipping (an amount of 0)", () => {
    storeFormat.freeShippingThresholdCents = 0;
    drawer([line("Rem")]);
    expect(document.querySelector(".sf-ship-meter")).toBeNull();
    expect(screen.getByRole("dialog").textContent).not.toMatch(/free shipping/);
  });
});

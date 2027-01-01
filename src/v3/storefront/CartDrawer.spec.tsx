import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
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

describe("the keyboard in the cart drawer", () => {
  /** The drawer over a cart that changes as it is pressed, or from elsewhere (`change`). */
  let change: (lines: CartLine[]) => void;
  function Shop({ start }: { start: CartLine[] }) {
    const [lines, setLines] = useState(start);
    change = setLines;
    return (
      <CartDrawer
        lines={lines}
        subtotal={0}
        currency="CAD"
        onQty={(id, quantity) =>
          setLines((all) => all.flatMap((l) => (l.variationId !== id ? [l] : quantity > 0 ? [{ ...l, quantity }] : [])))
        }
        onAdd={vi.fn()}
        onOpen={vi.fn()}
        onClose={vi.fn()}
      />
    );
  }
  const shop = (start: CartLine[]) =>
    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>
          <Shop start={start} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
  const less = (name: string) => within(screen.getByLabelText(`Quantity for ${name} figure`)).getByRole("button", { name: "Decrease" });
  const press = (button: HTMLElement) => {
    act(() => button.focus());
    fireEvent.click(button);
  };

  it("goes to the line that takes a removed one's place, then the one before, then Keep shopping", () => {
    shop([line("Rem"), line("Miku"), line("Asuka")]);
    press(less("Rem"));
    expect(document.activeElement).toBe(less("Miku"));
    press(less("Asuka"));
    expect(document.activeElement).toBe(less("Miku"));
    press(less("Miku"));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep shopping" }));
  });

  it("stays where it is when a line goes for another reason, or only its quantity changes", () => {
    shop([line("Rem"), { ...line("Miku"), quantity: 2 }]);
    press(less("Miku"));
    expect(document.activeElement).toBe(less("Miku"));
    const close = screen.getByRole("button", { name: "Close cart" });
    act(() => close.focus());
    act(() => change([line("Miku")]));
    expect(document.activeElement).toBe(close);
  });
});

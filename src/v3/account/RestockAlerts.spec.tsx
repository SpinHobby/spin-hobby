import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import type { Product } from "../types";
import { RestockAlerts } from "./RestockAlerts";

vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }));

const product = (id: string, name: string): Product => ({
  id,
  variationId: `${id}-v`,
  name,
  series: null,
  character: null,
  category: null,
  images: [],
  priceCents: 5500,
  compareAtCents: null,
  currency: "CAD",
  status: "out",
  stockCount: 0,
  releaseMonth: null,
  orderByDate: null,
  rank: null,
  maxPerCustomer: null,
});
const MIKU = { id: "alert-1", product: product("item-1", "Miku Figure") };
const REM = { id: "alert-2", product: product("item-2", "Rem Figure") };

let refusal: string | null;
let waiting: (typeof MIKU)[];
beforeEach(() => {
  refusal = null;
  waiting = [MIKU, REM];
  vi.mocked(api).mockImplementation(async () => {
    if (refusal) throw new Error(refusal);
    return { alerts: waiting };
  });
});
afterEach(cleanup);

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <RestockAlerts userId="u1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const cancelMiku = () => fireEvent.click(screen.getByRole("button", { name: "Cancel the alert for Miku Figure" }));

describe("RestockAlerts", () => {
  it("lists what the shopper waits for, with the product's status", async () => {
    show();
    await screen.findByText("Miku Figure");
    screen.getByText("Rem Figure");
    expect(screen.getAllByText("Sold out")).toHaveLength(2);
  });

  it("says so quietly when there is nothing", async () => {
    waiting = [];
    show();
    await screen.findByText("You're not waiting for anything.");
  });

  it("cancels by the alert's id, and the row goes", async () => {
    show();
    await screen.findByText("Miku Figure");
    cancelMiku();
    await waitFor(() => expect(screen.queryByText("Miku Figure")).toBeNull());
    screen.getByText("Rem Figure");
    expect(api).toHaveBeenCalledWith("/alerts/alert-1", { method: "DELETE" });
    // the pressed button went with its row: focus is on the list, not lost at the top of the page
    expect(document.activeElement).toBe(screen.getByRole("list").parentElement);
  });

  it("keeps the row and shows the error when a cancel fails", async () => {
    show();
    await screen.findByText("Miku Figure");
    refusal = "The server is asleep.";
    cancelMiku();
    await screen.findByText("The server is asleep.");
    screen.getByText("Miku Figure");
  });

  it("offers Retry when the list can't be loaded", async () => {
    refusal = "The server is asleep.";
    show();
    await screen.findByText("The server is asleep.");
    expect(screen.queryByText("You're not waiting for anything.")).toBeNull();
    refusal = null;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("Miku Figure");
  });
});

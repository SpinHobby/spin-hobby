import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { PackedSizeCounts } from "./PackedSizeCounts";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PackedSizeCounts />
    </QueryClientProvider>,
  );

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("packed sizes in Settings", () => {
  it("shows the three counts, and from an older API the products with only the default as a plain list", async () => {
    vi.mocked(api).mockResolvedValue({
      total: 6,
      counts: { product: 1, category: 3, shop: 2 },
      usingDefault: [
        { id: "a", name: "Can Badge Set", category: "Badges" },
        { id: "b", name: "Mystery Box", category: null },
      ],
    });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Fill in missing sizes" }));
    const dialog = screen.getByRole("dialog", { name: "Products without a packed size · 2" });
    within(dialog).getByText("Can Badge Set");
    within(dialog).getByText("No category");
    within(dialog).getByText(/can't save many sizes at once yet/);
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    screen.getByText("Of 6 products shoppers can see.");
  });

  it("has no list to open when every product has a size, and shows nothing without an answer", async () => {
    vi.mocked(api).mockResolvedValue({ total: 4, counts: { product: 1, category: 3, shop: 0 }, usingDefault: [] });
    show();
    await screen.findByText("Of 4 products shoppers can see.");
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    vi.mocked(api).mockRejectedValue(new Error("Not found"));
    const { container } = show();
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(container.textContent).toBe("");
  });
});

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { packedSizeColumns, packedSizeForm, readPackedSize } from "./packedSize";
import { ProductShipping } from "./ShippingRange";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const NO_SIZE = { parcelWeightG: null, parcelLengthCm: null, parcelWidthCm: null, parcelHeightCm: null };
const RANGE = {
  liveRates: true,
  priceCents: 3900,
  freeShippingThresholdCents: 7500,
  shipsFree: false,
  lowCents: 1140,
  highCents: 2710,
  destinations: [
    { place: "Calgary, AB", live: true, carrier: "UPS", service: "Standard", cents: 1140 },
    { place: "New York, NY", live: true, carrier: "UPS", service: "Standard", cents: 2710 },
  ],
};
const flat = (place: string) => ({ place, live: false, carrier: "Spin Hobby", service: "Standard", cents: 899 });

const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

function Section({ unsaved = false }: { unsaved?: boolean }) {
  const [size, setSize] = useState(packedSizeForm(NO_SIZE)!);
  return <ProductShipping productId="A/1" size={size} onChange={setSize} unsaved={unsaved} />;
}
/** Presses the button with the server answering this, and gives the text of the result. */
async function priced(answer: object) {
  vi.mocked(api).mockResolvedValue({ ...RANGE, ...answer });
  wrap(<Section />);
  fireEvent.click(screen.getByRole("button", { name: "Shipping cost" }));
  return (await screen.findByRole("status")).textContent;
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("a product's packed size in the drawer", () => {
  it("shows what is saved, and a blank for each part that is not", () => {
    expect(packedSizeForm({ ...NO_SIZE, parcelWeightG: 350 })).toEqual({
      parcelWeightG: "350",
      parcelLengthCm: "",
      parcelWidthCm: "",
      parcelHeightCm: "",
    });
  });

  it("has no fields for a server that does not send the size, so saving cannot clear it", () => {
    expect(packedSizeForm({})).toBeNull();
  });

  it("sends whole numbers, and null for a blank", () => {
    const typed = { parcelWeightG: " 350 ", parcelLengthCm: "12", parcelWidthCm: "", parcelHeightCm: " " };
    expect(packedSizeColumns(readPackedSize(typed)!)).toEqual({
      parcel_weight_g: 350,
      parcel_length_cm: 12,
      parcel_width_cm: null,
      parcel_height_cm: null,
    });
  });

  it.each(["0", "-3", "1.5", "2 kg", "100001"])("refuses %s", (weight) => {
    expect(readPackedSize({ ...packedSizeForm(NO_SIZE)!, parcelWeightG: weight })).toBeNull();
  });
});

describe("Shipping cost in the drawer", () => {
  it("asks only on a press, and shows the range beside the price and the free-shipping amount", async () => {
    vi.mocked(api).mockResolvedValue(RANGE);
    wrap(<Section />);
    fireEvent.change(screen.getByLabelText(/^Weight/), { target: { value: "350" } });
    expect(api).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Shipping cost" }));
    const result = await screen.findByRole("status");
    expect(vi.mocked(api).mock.calls).toEqual([["/admin/products/A%2F1/shipping-range", { method: "POST" }]]);
    within(result).getByText("$11.40 to $27.10");
    within(result).getByText("$39.00");
    within(result).getByText("$75.00");
    expect(result.textContent).toContain("Calgary, AB UPS Standard$11.40");
    expect(result.textContent).not.toContain("ships free");
  });

  it("says what the shop pays when the item alone ships free", async () => {
    expect(await priced({ shipsFree: true, priceCents: 22900 })).toContain(
      "so the shop pays the courier: $11.40 to $27.10 of its $229.00 price.",
    );
  });

  it("says when live rates are off, and never calls the flat price the courier's", async () => {
    const text = await priced({
      liveRates: false,
      shipsFree: true,
      lowCents: 899,
      highCents: 899,
      destinations: [flat("Calgary, AB"), flat("New York, NY")],
    });
    expect(text).toContain("Flat price$8.99");
    expect(text).toContain("Live courier rates are off");
    expect(text).toContain("What the courier charges is not known here.");
    expect(text).not.toContain("Cheapest courier");
  });

  it("tells couriers that did not answer from live rates being off", async () => {
    const text = await priced({ lowCents: 899, highCents: 899, destinations: [flat("Calgary, AB")] });
    expect(text).toContain("No courier answered");
    expect(text).not.toContain("rates are off");
  });

  it("names a place left out of the range", async () => {
    const text = await priced({ highCents: 1140, destinations: [RANGE.destinations[0], flat("New York, NY")] });
    expect(text).toContain("Cheapest courier$11.40Item");
    expect(text).toContain("No courier price for New York, NY: left out of the range.");
    expect(text).not.toContain("Spin Hobby");
  });

  it("shows a failure, and that unsaved changes are not priced", async () => {
    vi.mocked(api).mockRejectedValue(new Error("Too many requests"));
    wrap(<Section unsaved />);
    screen.getByText(/uses the saved size, category and price/);
    fireEvent.click(screen.getByRole("button", { name: "Shipping cost" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Too many requests");
  });
});

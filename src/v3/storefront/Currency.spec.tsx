import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { queryClient } from "../../lib/query";
import type { Currency } from "../format";
import { Footer } from "./Storefront";

vi.mock("../../features", async (original) => ({ ...(await original<typeof import("../../features")>()), isOn: () => false }));

function Page() {
  const [currency, setCurrency] = useState<Currency>("CAD");
  return (
    <Footer
      currency={currency}
      onCurrency={setCurrency}
      onNav={() => undefined}
      navShown={() => true}
      tabs={[]}
      onOpenTab={() => undefined}
    />
  );
}

afterEach(() => {
  cleanup();
  queryClient.clear();
});

it("says which currency the prices are in", () => {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const group = within(screen.getByRole("group", { name: "Currency" }));
  const pressed = () => ["CAD", "USD"].map((name) => group.getByRole("button", { name }).getAttribute("aria-pressed"));
  expect(pressed()).toEqual(["true", "false"]);
  fireEvent.click(group.getByRole("button", { name: "USD" }));
  expect(pressed()).toEqual(["false", "true"]);
  group.getByText("USD is an estimate · you pay in CAD");
});

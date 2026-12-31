// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { queryClient } from "./lib/query";
// loaded before the tests begin, so that a busy computer spends no test's time on it (App.tsx asks for it when it is needed)
import "./v3/checkout/Checkout";

const flags = vi.hoisted(() => ({ checkoutTruth: true }));
vi.mock("./features", async (original) => {
  const real = await original<typeof import("./features")>();
  const isOn: typeof real.isOn = (name) => (name === "checkoutTruth" ? flags.checkoutTruth : false);
  return { ...real, isOn };
});
vi.mock("./v3/storefront/Storefront", () => ({ default: () => <p>The shop</p> }));

const WAIT = { timeout: 20_000 };
vi.setConfig({ testTimeout: 60_000 });
const json = (body: object) =>
  new Response(JSON.stringify({ success: true, ...body }), { headers: { "Content-Type": "application/json" } });
/** Answers the shop's settings, once they are let through. */
let answerSettings: (settings: object) => void;

beforeEach(() => {
  flags.checkoutTruth = true;
  const settings = new Promise<Response>((resolve) => (answerSettings = (s) => resolve(json(s))));
  // the shop's server is away: nothing is answered but the settings, once let through (the page reads the photo backgrounds with them)
  vi.stubGlobal("fetch", (url: string) => {
    const { pathname } = new URL(url);
    if (pathname === "/product-photos/backgrounds") return Promise.resolve(json({ items: {} }));
    return pathname === "/checkout/config" ? settings : new Promise(() => undefined);
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("scrollTo", vi.fn());
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

function open(path: string) {
  window.history.replaceState(null, "", path);
  return render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  );
}
const thankYou = { name: "Thank you! Order #149" };

it("thanks the buyer on a reload of the confirmation while the shop's server doesn't answer", async () => {
  open("/checkout/success?order=149");
  await screen.findByRole("heading", thankYou, WAIT);
  screen.getByText(/Your order is in/);
  expect(document.title).toBe("Order confirmed | Spin Hobby");
});

it("keeps every other page, and the confirmation without its details card, waiting for the settings", async () => {
  const checkout = open("/checkout");
  await new Promise((r) => setTimeout(r, 200));
  expect(screen.queryByRole("heading")).toBeNull();
  checkout.unmount();
  flags.checkoutTruth = false;
  open("/checkout/success?order=149");
  await new Promise((r) => setTimeout(r, 200));
  expect(screen.queryByRole("heading")).toBeNull();
});

it("still shows the closed shop's page in its place once the settings say so", async () => {
  open("/checkout/success?order=149");
  await screen.findByRole("heading", thankYou, WAIT);
  answerSettings({ maintenanceMode: true, maintenanceMessage: "Back at noon" });
  await screen.findByText(/Back at noon/, undefined, WAIT);
  await waitFor(() => expect(screen.queryByRole("heading", thankYou)).toBeNull(), WAIT);
});

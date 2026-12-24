import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as features from "../../features";
import { api, type ApiRequest } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { productPath } from "../storefront/data";
import type { Product } from "../types";
import Sold from "./Sold";

const session = vi.hoisted(() => ({ email: null as string | null }));
vi.mock("../../lib/api", async (original) => ({
  ...(await original<typeof import("../../lib/api")>()),
  api: vi.fn(),
  getSession: () => (session.email ? { user: { email: session.email } } : null),
}));

const piece = (id: string, name: string) =>
  ({ id, name, series: null, images: [`https://photos.example/${id}.jpg`], status: "out" }) as unknown as Product;
const PIECES = [piece("p1", "Pekora Plush"), piece("p2", "Miko Keychain"), piece("p3", "Rem Figure")];

const requests = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([, init]) => init?.method === "POST")
    .map(([path, init]) => ({ path, body: JSON.parse(String(init?.body)) as unknown }));

/** The page with the same three pieces in two of its groups, as a Hololive figure is, and the first group ready to use. */
async function show(flag: boolean) {
  vi.spyOn(features, "isOn").mockImplementation((feature) => feature === "soldPageAsk" && flag);
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/sold"]}>
        <Sold />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const group = await screen.findByRole("region", { name: "Hololive and VTubers" });
  await within(group).findAllByRole("link");
  return within(group);
}

beforeEach(() => {
  session.email = null;
  vi.mocked(api).mockImplementation(((path: string, init?: ApiRequest) =>
    Promise.resolve(
      init?.method === "POST" ? { success: true } : { items: /q=hololive|group=figures/.test(path) ? PIECES : [] },
    )) as typeof api);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
});

describe("the sold pieces page", () => {
  it("offers to look for another of every piece, each button named after its piece", async () => {
    const group = await show(true);
    expect(group.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(
      PIECES.map((p) => `Ask us to find one: ${p.name}`),
    );
    screen.getByText(/Missed one\? Ask, and we'll look for another\./);
  });

  it("sends the request for the piece asked about and leaves the other cards closed", async () => {
    const group = await show(true);
    fireEvent.click(group.getByRole("button", { name: "Ask us to find one: Miko Keychain" }));
    expect(group.getAllByRole("button", { name: /^Ask us to find one/ })).toHaveLength(PIECES.length - 1);
    fireEvent.change(group.getByRole("textbox", { name: "Your email" }), { target: { value: "hana@example.com" } });
    fireEvent.click(group.getByRole("button", { name: "Ask" }));
    expect((await group.findByRole("status")).textContent).toBe("Got it. We'll email hana@example.com if we find one.");
    expect(requests()).toEqual([{ path: "/requests", body: { productId: "p2", email: "hana@example.com", note: null } }]);
  });

  it("fills in a signed-in shopper's email", async () => {
    session.email = "aki@example.com";
    const group = await show(true);
    fireEvent.click(group.getByRole("button", { name: "Ask us to find one: Rem Figure" }));
    expect((group.getByRole("textbox", { name: "Your email" }) as HTMLInputElement).value).toBe("aki@example.com");
  });

  it.each([true, false])("opens the product's page from its photo (ask button on: %s)", async (flag) => {
    const group = await show(flag);
    expect(group.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(PIECES.map(productPath));
  });

  it("neither asks nor mentions asking while the flag is off", async () => {
    const group = await show(false);
    expect(group.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByText(/Missed one\?/)).toBeNull();
  });
});

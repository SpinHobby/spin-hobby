import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import type { Product } from "../types";
import { FollowBox } from "./Suggestions";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const FIGURE = { id: "FIG1", series: "Re:Zero", manufacturer: "Taito", character: "Rem" } as Product;

/** A server that says whether arrivals can be followed (null: too old to know the address) and takes every follow. */
const server = (arrivals: boolean | null) =>
  vi.mocked(api).mockImplementation(((path: string, init?: RequestInit) => {
    if (init?.method === "POST") return Promise.resolve({});
    return path === "/arrival-follows" && arrivals !== null
      ? Promise.resolve({ enabled: arrivals })
      : Promise.reject(Object.assign(new Error("Not found."), { status: 404 }));
  }) as typeof api);
const sent = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([, init]) => init?.method === "POST")
    .map(([path, init]) => ({ path, ...(JSON.parse(init!.body as string) as object) }));

const show = (p: Product = FIGURE) =>
  render(
    <QueryClientProvider client={queryClient}>
      <FollowBox p={p} email="fan@example.com" />
    </QueryClientProvider>,
  );
const ticks = () => screen.getAllByRole("checkbox").map((box) => [box.closest("label")!.textContent, (box as HTMLInputElement).checked]);
const save = () => fireEvent.click(screen.getByRole("button", { name: "Email me" }));

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.mocked(api).mockReset();
});

describe("FollowBox", () => {
  it.each([
    ["has new arrivals switched off", false],
    ["is too old to know them", null],
  ])("offers pre-order news only, as before, when the server %s", async (_, arrivals) => {
    server(arrivals);
    show();
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
    screen.getByText("Get new pre-orders first");
    expect(ticks()).toEqual([
      ["Re:Zero (series)", true],
      ["Taito (maker)", true],
    ]);
    save();
    expect((await screen.findByRole("status")).textContent).toBe(
      "✓ We'll email fan@example.com when new pre-orders open for Re:Zero and Taito.",
    );
    expect(sent()).toEqual([
      { path: "/follows", email: "fan@example.com", kind: "series", name: "Re:Zero" },
      { path: "/follows", email: "fan@example.com", kind: "maker", name: "Taito" },
    ]);
  });

  it("offers new arrivals too, unticked, and joins only the lists that were ticked", async () => {
    server(true);
    show();
    await screen.findByText("Hear about new items first");
    expect(ticks()).toEqual([
      ["Re:Zero (series)", true],
      ["Taito (maker)", true],
      ["Taito (maker)", false],
      ["Rem (character)", false],
    ]);
    const [, maker, , character] = screen.getAllByRole("checkbox");
    for (const box of [maker, character]) fireEvent.click(box);
    save();
    expect((await screen.findByRole("status")).textContent).toBe(
      "✓ We'll email fan@example.com when new pre-orders open for Re:Zero and when something new arrives for Rem.",
    );
    expect(sent()).toEqual([
      { path: "/follows", email: "fan@example.com", kind: "series", name: "Re:Zero" },
      { path: "/arrival-follows", email: "fan@example.com", kind: "character", name: "Rem" },
    ]);
  });

  it("shows for a product with only a character, and asks for a tick", async () => {
    server(true);
    show({ ...FIGURE, series: null, manufacturer: null });
    await screen.findByText("Hear about new items first");
    expect(ticks()).toEqual([["Rem (character)", false]]);
    save();
    screen.getByText("Tick at least one.");
    expect(sent()).toEqual([]);
  });

  it("shows nothing for a product with nothing to follow", async () => {
    server(true);
    const { container } = show({ ...FIGURE, series: null, manufacturer: null, character: null });
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(container.innerHTML).toBe("");
  });
});

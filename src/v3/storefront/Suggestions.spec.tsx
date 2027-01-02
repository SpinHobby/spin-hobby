import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query";
import type { Product } from "../types";
import { FollowBox, PreorderDigestBox } from "./Suggestions";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const FIGURE = { id: "FIG1", series: "Re:Zero", manufacturer: "Taito", character: "Rem" } as Product;

const KINDS = ["series", "maker", "character"];
/** A server that answers this about following arrivals (null: too old to know the address) and takes every follow. */
const server = (arrivals: { enabled: boolean; kinds?: string[] } | null) =>
  vi.mocked(api).mockImplementation(((path: string, init?: RequestInit) => {
    if (init?.method === "POST") return Promise.resolve({});
    return path === "/arrival-follows" && arrivals !== null
      ? Promise.resolve(arrivals)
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
    ["has new arrivals switched off", { enabled: false, kinds: KINDS }],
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
    server({ enabled: true, kinds: KINDS });
    show();
    await screen.findByText("Hear about new items first");
    expect(ticks()).toEqual([
      ["Re:Zero (series)", true],
      ["Taito (maker)", true],
      ["Tell me when more Re:Zero arrives", false],
      ["Taito (maker)", false],
      ["Rem (character)", false],
    ]);
    const [preorderSeries, , series, , character] = screen.getAllByRole("checkbox");
    for (const box of [preorderSeries, series, character]) fireEvent.click(box);
    save();
    expect((await screen.findByRole("status")).textContent).toBe(
      "✓ We'll email fan@example.com when new pre-orders open for Taito and when something new arrives for Re:Zero and Rem.",
    );
    expect(sent()).toEqual([
      { path: "/follows", email: "fan@example.com", kind: "maker", name: "Taito" },
      { path: "/arrival-follows", email: "fan@example.com", kind: "series", name: "Re:Zero" },
      { path: "/arrival-follows", email: "fan@example.com", kind: "character", name: "Rem" },
    ]);
  });

  it("does not offer the series on a server that takes only makers and characters", async () => {
    server({ enabled: true });
    show();
    await screen.findByText("Hear about new items first");
    expect(ticks()).toEqual([
      ["Re:Zero (series)", true],
      ["Taito (maker)", true],
      ["Taito (maker)", false],
      ["Rem (character)", false],
    ]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Rem (character)" }));
    save();
    await screen.findByRole("status");
    expect(sent()).toContainEqual({ path: "/arrival-follows", email: "fan@example.com", kind: "character", name: "Rem" });
  });

  it("lists three names with a comma and one 'and'", async () => {
    server({ enabled: true, kinds: KINDS });
    show();
    await screen.findByText("Hear about new items first");
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    save();
    expect((await screen.findByRole("status")).textContent).toBe(
      "✓ We'll email fan@example.com when something new arrives for Re:Zero, Taito and Rem.",
    );
  });

  it("says a name once when it is both the series and the character", async () => {
    server({ enabled: true, kinds: KINDS });
    show({ ...FIGURE, series: "Hatsune Miku", manufacturer: null, character: "Hatsune Miku" });
    await screen.findByText("Hear about new items first");
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    save();
    expect((await screen.findByRole("status")).textContent).toBe(
      "✓ We'll email fan@example.com when something new arrives for Hatsune Miku.",
    );
    expect(sent().map((s) => s.path)).toEqual(["/arrival-follows", "/arrival-follows"]);
  });

  it("shows for a product with only a character, and asks for a tick", async () => {
    server({ enabled: true, kinds: KINDS });
    show({ ...FIGURE, series: null, manufacturer: null });
    await screen.findByText("Hear about new items first");
    expect(ticks()).toEqual([["Rem (character)", false]]);
    save();
    screen.getByText("Tick at least one.");
    expect(sent()).toEqual([]);
  });

  it("shows nothing for a product with nothing to follow", async () => {
    server({ enabled: true, kinds: KINDS });
    const { container } = show({ ...FIGURE, series: null, manufacturer: null, character: null });
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(container.innerHTML).toBe("");
  });
});

describe("an error in the email forms", () => {
  const refuse = (message: string, status: number) =>
    vi
      .mocked(api)
      .mockImplementation(((_path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? Promise.reject(Object.assign(new Error(message), { status }))
          : Promise.resolve({ enabled: false })) as typeof api);
  const email = () => screen.getByRole("textbox", { name: "Your email" });
  const digest = () => render(<PreorderDigestBox email="fan@example.com" />);

  it.each([
    ["the product page's box", show],
    ["the pre-order news box", digest],
  ])("is announced and tied to the email box in %s", async (_, open) => {
    refuse("Too many requests.", 429);
    open();
    expect(email().hasAttribute("aria-describedby")).toBe(false);
    save();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Too many requests.");
    expect(email().getAttribute("aria-describedby")).toBe(alert.id);
    expect(email().hasAttribute("aria-invalid")).toBe(false);

    await screen.findByRole("button", { name: "Email me" });
    refuse("Enter a valid email address.", 400);
    save();
    await vi.waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Enter a valid email address."));
    expect(email().getAttribute("aria-invalid")).toBe("true");
  });

  it("is tied to the tick boxes when nothing is ticked", async () => {
    refuse("", 500);
    show();
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    save();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Tick at least one.");
    expect(screen.getByRole("group").getAttribute("aria-describedby")).toBe(alert.id);
    expect(email().hasAttribute("aria-describedby")).toBe(false);
    expect(email().hasAttribute("aria-invalid")).toBe(false);
  });

  it("is a new alert each time the form is sent with nothing ticked, so it is read out again", () => {
    refuse("", 500);
    show();
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    save();
    const first = screen.getByRole("alert");
    save();
    const second = screen.getByRole("alert");
    expect(second === first).toBe(false);
    expect(second.textContent).toBe("Tick at least one.");
    expect(screen.getByRole("group").getAttribute("aria-describedby")).toBe(second.id);
  });
});

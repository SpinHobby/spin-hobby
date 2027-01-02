import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
async function show(flag: boolean, name: Parameters<typeof features.isOn>[0] = "soldPageAsk") {
  vi.spyOn(features, "isOn").mockImplementation((feature) => feature === name && flag);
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

describe("sold pieces that could not be read", () => {
  /** The page while every request `fails` picks is refused. */
  function openFailing(fails: (path: string) => boolean) {
    vi.mocked(api).mockImplementation(((path: string) =>
      fails(path)
        ? Promise.reject(new Error("The server is busy."))
        : Promise.resolve({ items: /q=hololive|group=figures/.test(path) ? PIECES : [] })) as typeof api);
    vi.spyOn(features, "isOn").mockReturnValue(false);
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/sold"]}>
          <Sold />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  const answerAgain = () =>
    vi
      .mocked(api)
      .mockImplementation(((path: string) =>
        Promise.resolve({ items: /q=hololive|group=figures/.test(path) ? PIECES : [] })) as typeof api);

  it("says so under the group's own heading, with a way to try again, and the other groups show theirs", async () => {
    openFailing((path) => path.includes("q=hololive"));
    const group = within(await screen.findByRole("region", { name: "Hololive and VTubers" }));
    expect((await group.findByRole("status")).textContent).toBe("These pieces couldn't be loaded.");
    await within(screen.getByRole("region", { name: "Figures" })).findAllByRole("link");
    answerAgain();
    fireEvent.click(group.getByRole("button", { name: "Try again: Hololive and VTubers" }));
    expect(await group.findAllByRole("link")).toHaveLength(PIECES.length);
    expect(group.queryByRole("status")).toBeNull();
  });

  it("says it once when no group could be read, and tries them all again", async () => {
    const { container } = openFailing((path) => path.startsWith("/products?"));
    const button = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toEqual(["The sold pieces couldn't be loaded."]);
    expect(container.querySelectorAll(".sold-item--wait")).toHaveLength(0);
    vi.mocked(api).mockClear();
    answerAgain();
    fireEvent.click(button);
    await within(await screen.findByRole("region", { name: "Hololive and VTubers" })).findAllByRole("link");
    expect(vi.mocked(api).mock.calls.filter(([path]) => path.startsWith("/products?"))).toHaveLength(8);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("booth photos on the sold pieces page", () => {
  const booth = (id: string, caption: string | null, eventName: string | null) => ({
    id,
    imageUrl: `https://photos.example/booth-${id}.jpg`,
    caption,
    eventName,
  });
  /** The usual page, with `answer` for the booth photos. */
  const serveBooth = (answer: () => Promise<unknown>) =>
    vi
      .mocked(api)
      .mockImplementation(((path: string) =>
        path === "/booth-photos" ? answer() : Promise.resolve({ items: path.includes("q=hololive") ? PIECES : [] })) as typeof api);
  const servePhotos = (photos: unknown[]) => serveBooth(() => Promise.resolve({ photos }));
  const askedForPhotos = () => vi.mocked(api).mock.calls.some(([path]) => path === "/booth-photos");
  const noRow = () => expect(screen.queryByRole("heading", { name: "Our booth" })).toBeNull();

  it("shows them between the intro and the first group, each with a text alternative", async () => {
    servePhotos([booth("a", "Plushies on the back wall", "Otafest"), booth("b", null, "Animethon"), booth("c", null, null)]);
    await show(true, "soldBoothPhotos");
    const row = await screen.findByRole("region", { name: "Our booth" });
    expect(
      within(row)
        .getAllByRole("img")
        .map((img) => img.getAttribute("alt")),
    ).toEqual(["Plushies on the back wall", "Our booth at Animethon", "Our booth"]);
    expect(within(row).queryByRole("button")).toBeNull();
    expect(row.previousElementSibling).toBe(screen.getByText(/one of a kind/));
    expect(row.nextElementSibling).toBe(screen.getByRole("region", { name: "Hololive and VTubers" }));
  });

  it("starts with four and shows the rest when asked", async () => {
    servePhotos(["a", "b", "c", "d", "e", "f"].map((id) => booth(id, `Table ${id}`, null)));
    await show(true, "soldBoothPhotos");
    const row = within(await screen.findByRole("region", { name: "Our booth" }));
    expect(row.getAllByRole("img")).toHaveLength(4);
    fireEvent.click(row.getByRole("button", { name: "Show 2 more" }));
    expect(row.getAllByRole("img")).toHaveLength(6);
    expect(row.queryByRole("button")).toBeNull();
  });

  it.each([
    ["there are none", () => Promise.resolve({ photos: [] })],
    ["the request fails", () => Promise.reject(new Error("no such page"))],
  ])("leaves the row out when %s", async (_, answer) => {
    serveBooth(answer);
    await show(true, "soldBoothPhotos");
    await waitFor(() => expect(queryClient.getQueryData(["booth-photos"])).toEqual([]));
    noRow();
  });

  it("neither shows nor asks for them while the flag is off", async () => {
    servePhotos([booth("a", "Plushies on the back wall", "Otafest")]);
    await show(false, "soldBoothPhotos");
    noRow();
    expect(askedForPhotos()).toBe(false);
  });
});

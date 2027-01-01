import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askHref } from "../../components/shop/priceOnRequest";
import { isOn } from "../../features";
import { api, getSession, type Session } from "../../lib/api";
import OrderStatus from "./OrderStatus";
import Support from "./Support";

vi.mock("../../lib/api", async (original) => ({
  ...(await original<typeof import("../../lib/api")>()),
  api: vi.fn(),
  getSession: vi.fn(() => null),
}));
vi.mock("../../features", async (original) => ({ ...(await original<typeof import("../../features")>()), isOn: vi.fn() }));
vi.mock("../storeConfig", () => ({ useStoreConfig: () => null }));

const TOPICS = ["Order question", "Pre-order", "Shipping", "Damaged or wrong item", "Something else"];
const refusal = (status: number, code?: string) => Object.assign(new Error("No"), { status, payload: { code } });

/** What the server answers, and how long the page has been open. */
let answer: () => Promise<unknown>;
let clock = 0;
const sent = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([path]) => path === "/contact")
    .map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);

beforeEach(() => {
  vi.mocked(isOn).mockImplementation((feature) => feature === "contactForm");
  vi.mocked(getSession).mockReturnValue(null);
  answer = () => Promise.resolve({ success: true });
  vi.mocked(api)
    .mockReset()
    .mockImplementation((() => answer()) as typeof api);
  clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn() as typeof window.scrollTo;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (at = "/support") => {
  const view = render(
    <MemoryRouter initialEntries={[at]}>
      <Support />
    </MemoryRouter>,
  );
  clock = 20_000; // the form has been open a while
  return view;
};
const topic = (name: string) => screen.getByRole("button", { name });
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name });
const type = (name: RegExp, value: string) => fireEvent.change(box(name), { target: { value } });
const press = () => fireEvent.click(screen.getByRole("button", { name: "Send message" }));
const fill = () => {
  type(/^Your email/, " hana@example.com ");
  type(/^How can we help/, "Where is my parcel?\n");
};

describe("the contact form", () => {
  it("is not there with the flag off: the topics open the mail app, as before", () => {
    vi.mocked(isOn).mockReturnValue(false);
    show("/support?topic=order&order=41");
    for (const name of TOPICS) expect(screen.getByRole("link", { name }).getAttribute("href")).toMatch(/^mailto:/);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getAllByRole("link", { name: "Email us", hidden: true })).toHaveLength(2);
    expect(screen.getByText(/Email us and we'll get back to you/)).toBeTruthy();
    expect(askHref({ id: "FIG1", name: "Rem" })).toMatch(/^mailto:/);
  });

  it("opens with the topic pressed, and keeps the shop's address on the page", () => {
    show();
    expect(screen.getByText(/Write to us and we'll get back to you/)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(topic("Damaged or wrong item"));
    expect(topic("Damaged or wrong item").getAttribute("aria-pressed")).toBe("true");
    expect(box(/^What arrived/)).toBeTruthy();
    expect(screen.getByText(/photos of the item and the packaging by replying/)).toBeTruthy();
    const contact = screen.getByRole("region", { name: "Contact us" });
    expect(within(contact).getByRole("link", { name: /@/ }).getAttribute("href")).toMatch(/^mailto:/);
  });

  it("keeps what was typed when another topic is pressed", () => {
    show();
    fireEvent.click(topic("Order question"));
    fill();
    fireEvent.click(topic("Shipping"));
    expect(box(/^How can we help/).value).toContain("Where is my parcel?");
  });

  it("sends the message and says so", async () => {
    show("/support?topic=order&order=41");
    expect(box(/^Order number/).value).toBe("41");
    fill();
    press();
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("We have your message"));
    expect(screen.getByRole("status").textContent).toContain("hana@example.com");
    expect(document.activeElement).toBe(screen.getByRole("status"));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(sent()).toEqual([
      { topic: "order", email: "hana@example.com", orderNumber: "41", message: "Where is my parcel?", openMs: 20_000 },
    ]);
    // another topic starts an empty form
    fireEvent.click(topic("Something else"));
    expect(box(/^How can we help/).value).toBe("");
  });

  it("fills in a signed-in shopper's email, and names the product it came from", async () => {
    vi.mocked(getSession).mockReturnValue({ user: { email: "fan@example.com" } } as Session);
    const href = askHref({ id: "FIG1", name: "Rem" });
    expect(href).toBe("/support?topic=other&product=FIG1#contact");
    show(href);
    expect(box(/^Your email/).value).toBe("fan@example.com");
    type(/^How can we help/, "What does this cost?");
    press();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ topic: "other", productId: "FIG1" });
  });

  it("shows each problem at its box and puts the cursor in the first one", () => {
    show("/support?topic=order&order=41");
    type(/^Order number/, "12a");
    press();
    expect(document.activeElement).toBe(box(/^Your email/));
    expect(screen.getAllByRole("alert")).toHaveLength(3);
    type(/^Your email/, "hana@example.com");
    press();
    expect(document.activeElement).toBe(box(/^Order number/));
    type(/^Order number/, "#12");
    type(/^How can we help/, "x".repeat(3001));
    press();
    expect(document.activeElement).toBe(box(/^How can we help/));
    expect(screen.getByRole("alert").textContent).toContain("3,000");
    expect(sent()).toEqual([]);
  });

  it("shows a refusal from the server at the box it is about", async () => {
    answer = () => Promise.reject(refusal(400, "ORDER_NUMBER_INVALID"));
    show("/support?topic=order&order=41");
    fill();
    press();
    await waitFor(() => expect(document.activeElement).toBe(box(/^Order number/)));
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it.each([
    [refusal(503, "CONTACT_NOT_SENT"), "couldn't send your message"],
    [refusal(503, "CONTACT_BUSY"), "Please email us at"],
    [refusal(404, "CONTACT_FORM_OFF"), "Please email us at"],
    [refusal(400, "CONTACT_REFUSED"), "Please email us at"],
    [refusal(0), "couldn't send your message"],
    [refusal(429, "RATE_LIMITED"), "Try again in an hour"],
  ])("never says sent when it was not, keeps the text and offers the address (%#)", async (error, words) => {
    answer = () => Promise.reject(error);
    show("/support?topic=order");
    fill();
    press();
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain(words));
    // "try again" only where trying again can work
    expect(/try again/i.test(screen.getByRole("status").textContent ?? "")).toBe(words !== "Please email us at");
    expect(within(screen.getByRole("status")).getByRole("link").getAttribute("href")).toMatch(/^mailto:/);
    expect(box(/^How can we help/).value).toBe("Where is my parcel?\n");
    answer = () => Promise.resolve({ success: true });
    press();
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("We have your message"));
  });

  it("sends once for a double press", async () => {
    let done: (v: unknown) => void = () => undefined;
    answer = () => new Promise((resolve) => (done = resolve));
    show("/support?topic=order");
    fill();
    const form = screen.getByRole("form", { name: "Write to us" });
    fireEvent.submit(form);
    fireEvent.submit(form);
    await act(async () => done({ success: true }));
    expect(sent()).toHaveLength(1);
  });

  it("leads from an answer further down to the form", () => {
    show();
    const links = screen.getAllByRole("button", { name: "Write to us", hidden: true });
    fireEvent.click(links[1]);
    expect(topic("Damaged or wrong item").getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Contact us" }));
  });
});

describe("the link on Order status", () => {
  const page = () =>
    render(
      <MemoryRouter initialEntries={["/order-status?order=41"]}>
        <OrderStatus />
      </MemoryRouter>,
    );
  it("carries the order number, never the email", () => {
    page();
    fireEvent.change(box(/^Email/), { target: { value: "hana@example.com" } });
    expect(screen.getByRole("link", { name: "Write to us" }).getAttribute("href")).toBe("/support?topic=order&order=41#contact");
  });
  it("is not there with the flag off", () => {
    vi.mocked(isOn).mockReturnValue(false);
    page();
    expect(screen.queryByRole("link", { name: "Write to us" })).toBeNull();
  });
});

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { DiscountsScreen } from "./Discounts";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const saved = {
  id: "code-1",
  code: "XMAS10",
  kind: "percent",
  value: 10,
  min_subtotal_cents: 0,
  starts_at: null,
  ends_at: "2026-12-25T05:59:59.000Z", // the end of Dec 24 in Calgary, already Dec 25 in Tokyo
  max_uses: null,
  uses: 0,
  once_per_customer: false,
  active: true,
  note: null,
  created_at: "2026-12-01T18:00:00.000Z",
};
/** What was sent with `method`. */
const sent = (method: string) =>
  vi
    .mocked(api)
    .mock.calls.filter(([, init]) => init?.method === method)
    .map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
const type = (label: RegExp, value: string, within_ = screen as Pick<typeof screen, "getByLabelText">) =>
  fireEvent.change(within_.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.mocked(api).mockImplementation((async (_path: string, init?: RequestInit) =>
    init?.method ? { code: { ...saved, ...JSON.parse(String(init.body)) } } : { codes: [saved] }) as typeof api);
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

// the browser's own clock is ahead of the shop's, behind it, and the same
describe.each(["Asia/Tokyo", "Pacific/Honolulu", "America/Edmonton"])("a discount code's days in a browser in %s", (zone) => {
  beforeEach(() => vi.stubEnv("TZ", zone));

  it("saves the start and end typed as Calgary days, with the once-per-customer setting", async () => {
    render(<DiscountsScreen ctx={{ flash: vi.fn() } as unknown as Ctx} />);
    type(/^Code/, "SPRING10");
    type(/^Percent off/, "10");
    type(/^Starts/, "2026-12-20");
    type(/^Ends/, "2026-12-24");
    fireEvent.click(screen.getByLabelText(/^One use per customer/));
    fireEvent.click(screen.getByRole("button", { name: "Create code" }));
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]).toMatchObject({
      startsAt: "2026-12-20T06:00:00.000Z",
      endsAt: "2026-12-25T05:59:59.000Z",
      oncePerCustomer: true,
    });
  });

  it("reads a saved end back as its Calgary day, and leaves it alone when only another field changes", async () => {
    render(<DiscountsScreen ctx={{ flash: vi.fn() } as unknown as Ctx} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const drawer = within(screen.getByRole("dialog"));
    expect((drawer.getByLabelText(/^Ends/) as HTMLInputElement).value).toBe("2026-12-24");
    fireEvent.click(drawer.getByLabelText(/^One use per customer/));
    fireEvent.click(drawer.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent("PATCH")).toEqual([{ oncePerCustomer: true }]));
  });

  it("clears an end date, and sends no start or end when none is typed", async () => {
    render(<DiscountsScreen ctx={{ flash: vi.fn() } as unknown as Ctx} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const drawer = within(screen.getByRole("dialog"));
    type(/^Ends/, "", drawer);
    fireEvent.click(drawer.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent("PATCH")).toEqual([{ endsAt: null }]));
  });
});

describe("the amount and minimum of a new code", () => {
  /** Fills in the form and presses Create code; returns what it says is wrong, if anything. */
  const create = (kind: "percent" | "amount", value: string, min = "") => {
    render(<DiscountsScreen ctx={{ flash: vi.fn() } as unknown as Ctx} />);
    type(/^Code/, "SPRING10");
    if (kind === "amount") fireEvent.click(screen.getByRole("radio", { name: "$ off" }));
    type(/^(Percent|Dollars) off/, value);
    type(/^Minimum order/, min);
    fireEvent.click(screen.getByRole("button", { name: "Create code" }));
    return document.querySelector(".ad-discount-form__error")?.textContent;
  };

  it.each([
    ["percent", "12.5", "", "The percentage must be a whole number from 1 to 100."],
    ["percent", "101", "", "The percentage must be a whole number from 1 to 100."],
    ["percent", "0", "", "The percentage must be a whole number from 1 to 100."],
    ["amount", "5.555", "", "Enter how much it takes off as an amount such as 5.00."],
    ["amount", "0.00", "", "Enter how much it takes off as an amount such as 5.00."],
    ["amount", "10", "50.00.", "Enter the minimum as an amount such as 50.00, or leave it empty."],
  ] as const)("refuses %s %j with minimum %j", (kind, value, min, why) => {
    expect(create(kind, value, min)).toBe(why);
    expect(sent("POST")).toHaveLength(0);
  });

  it.each([
    ["percent", "10", "", { value: 10, minSubtotalCents: 0 }],
    ["amount", "$5.50", "50", { value: 550, minSubtotalCents: 5000 }],
  ] as const)("sends %s %j with minimum %j as typed", async (kind, value, min, body) => {
    expect(create(kind, value, min)).toBeUndefined();
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]).toMatchObject({ kind, ...body });
  });
});

describe("a free-shipping code", () => {
  const free = { ...saved, id: "code-2", code: "SHIPFREE", kind: "shipping", value: 1, uses: 3 };
  const show = () => render(<DiscountsScreen ctx={{ flash: vi.fn() } as unknown as Ctx} />);

  it("is made with no value: the value box goes, and none is sent", async () => {
    show();
    type(/^Percent off/, "10"); // typed before the kind was changed
    fireEvent.click(screen.getByRole("radio", { name: "Free shipping" }));
    expect(screen.queryByLabelText(/^(Percent|Dollars) off/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create code" }));
    screen.getByText("Enter a code.");
    type(/^Code/, "shipfree");
    type(/^Minimum order/, "20");
    fireEvent.click(screen.getByRole("button", { name: "Create code" }));
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]).toMatchObject({ code: "SHIPFREE", kind: "shipping", minSubtotalCents: 2000 });
    expect(sent("POST")[0]).not.toHaveProperty("value");
  });

  it("still asks the other kinds for a value", () => {
    show();
    type(/^Code/, "SPRING10");
    fireEvent.click(screen.getByRole("button", { name: "Create code" }));
    screen.getByText("Enter a code and how much it takes off.");
    expect(sent("POST")).toHaveLength(0);
  });

  it("is listed as free shipping, never by an amount, and its limits can be edited", async () => {
    vi.mocked(api).mockImplementation((async (_path: string, init?: RequestInit) =>
      init?.method ? { code: { ...free, ...JSON.parse(String(init.body)) } } : { codes: [free] }) as typeof api);
    show();
    const row = (await screen.findByText("SHIPFREE")).closest<HTMLElement>('[role="row"]')!;
    expect(row.textContent).toContain("Free shipping");
    expect(row.textContent).not.toMatch(/\$| off/);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const drawer = within(screen.getByRole("dialog"));
    drawer.getByText(/^Free shipping · the code and its kind can't be changed here/);
    type(/^Use limit/, "9", drawer);
    fireEvent.click(drawer.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent("PATCH")).toEqual([{ maxUses: 9 }]));
  });
});

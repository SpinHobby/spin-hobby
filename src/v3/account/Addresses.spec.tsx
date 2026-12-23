import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { Addresses } from "./Addresses";

vi.mock("@/lib/api", () => ({ api: vi.fn() }));

const HOME = {
  id: "a1",
  firstName: "Aki",
  lastName: "Tanaka",
  address1: "10 Jasper Ave",
  address2: null as string | null,
  city: "Edmonton",
  province: "AB",
  postalCode: "T5J 0N3",
  country: "CA",
  phone: "780-555-0100" as string | null,
  isDefault: true,
};
const WORK = {
  ...HOME,
  id: "a2",
  address1: "9 Pike St",
  city: "Seattle",
  province: "WA",
  postalCode: "98101",
  country: "US",
  phone: null,
  isDefault: false,
};

/** The server's list; a test changes it to what the server would hold after a save. */
let stored: (typeof HOME)[];
/** What the server refuses, by method and path. */
let refused: Record<string, string>;

beforeEach(() => {
  stored = [HOME, WORK];
  refused = {};
  vi.mocked(api).mockImplementation(async (path, init) => {
    const request = `${init?.method ?? "GET"} ${path}`;
    if (refused[request]) throw new Error(refused[request]);
    return { addresses: stored };
  });
});
afterEach(cleanup);

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Addresses userId="u1" />
    </QueryClientProvider>,
  );
/** The changes sent to the server: [method and path, body]. */
const sent = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([, init]) => init?.method)
    .map(([path, init]) => [`${init?.method} ${path}`, init?.body ? JSON.parse(init.body as string) : undefined]);
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** The button that was pressed is gone, so focus is on the box around "Add an address", not lost at the top of the page. */
const keyboardAtStart = () => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add an address" }).parentElement);

describe("Addresses", () => {
  it("shows each address and marks the default one, which needs no Make default button", async () => {
    show();
    await screen.findByText("10 Jasper Ave");
    screen.getByText("Edmonton, AB T5J 0N3");
    screen.getByText("Canada");
    screen.getByText("780-555-0100");
    screen.getByText("United States");
    expect(screen.getAllByText("DEFAULT")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Make default: 10 Jasper Ave" })).toBeNull();
    screen.getByRole("button", { name: "Make default: 9 Pike St" });
  });

  it("invites the shopper to add one when there are none", async () => {
    stored = [];
    show();
    await screen.findByText("No saved addresses");
    press("Add an address");
    screen.getByRole("dialog", { name: "Add an address" });
  });

  it("shows a failed load with Retry, not an empty list", async () => {
    refused["GET /account/addresses"] = "The server is asleep.";
    show();
    await screen.findByText("The server is asleep.");
    expect(screen.queryByText("No saved addresses")).toBeNull();
    refused = {};
    press("Retry");
    await screen.findByText("10 Jasper Ave");
    expect(screen.queryByText("The server is asleep.")).toBeNull();
  });

  it("marks what is missing instead of sending it", async () => {
    stored = [];
    show();
    await screen.findByText("No saved addresses");
    press("Add an address");
    expect(screen.queryByText("Required")).toBeNull();
    press("Save address");
    expect(screen.getAllByText("Required")).toHaveLength(5);
    screen.getByText("Use A1A 1A1");
    expect(sent()).toEqual([]);
  });

  it("adds an address in the shape the server takes, then shows the server's list", async () => {
    stored = [];
    show();
    await screen.findByText("No saved addresses");
    press("Add an address");
    type(/^First name/, "Aki");
    type(/^Last name/, "Tanaka");
    type(/^Address/, "10 Jasper Ave");
    type(/^City/, "Edmonton");
    type(/^Province/, "AB");
    type(/^Postal code/, "t5j0n3");
    type(/^Phone/, "7805550100");
    stored = [HOME];
    press("Save address");
    await screen.findByText("DEFAULT");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent()).toEqual([
      [
        "POST /account/addresses",
        {
          firstName: "Aki",
          lastName: "Tanaka",
          phone: "780-555-0100",
          address: { address1: "10 Jasper Ave", address2: "", city: "Edmonton", province: "AB", postalCode: "T5J 0N3", country: "CA" },
        },
      ],
    ]);
  });

  it("says so when the postal code is in another province", async () => {
    show();
    await screen.findByText("10 Jasper Ave");
    press("Edit 10 Jasper Ave");
    type(/^Province/, "ON");
    press("Save address");
    screen.getByText("Not in this province");
    screen.getByText(/T5J 0N3 is in Alberta, but the province chosen is Ontario/);
    expect(sent()).toEqual([]);
  });

  it("asks for a state and a ZIP code when the country changes to the United States", async () => {
    show();
    await screen.findByText("10 Jasper Ave");
    press("Edit 10 Jasper Ave");
    type(/^Country/, "US");
    const state = screen.getByLabelText(/^State/) as HTMLSelectElement;
    expect(state.value).toBe("");
    within(state).getByText("Washington");
    screen.getByLabelText(/^ZIP code/);
  });

  it("keeps the form open with the server's message when an edit is refused", async () => {
    refused["PUT /account/addresses/a2"] = "Enter a phone number like 416 555 0123.";
    show();
    await screen.findByText("9 Pike St");
    press("Edit 9 Pike St");
    type(/^Phone/, "416");
    press("Save address");
    await screen.findByText("Enter a phone number like 416 555 0123.");
    expect((screen.getByLabelText(/^Phone/) as HTMLInputElement).value).toBe("416");
    screen.getByRole("dialog", { name: "Edit address" });
  });

  it("deletes only after asking, and shows which address is the default now", async () => {
    show();
    await screen.findByText("10 Jasper Ave");
    press("Delete 10 Jasper Ave");
    expect(sent()).toEqual([]);
    stored = [{ ...WORK, isDefault: true }];
    press("Delete address");
    await waitFor(() => expect(screen.queryByText("10 Jasper Ave")).toBeNull());
    expect(sent()).toEqual([["DELETE /account/addresses/a1", undefined]]);
    screen.getByText("DEFAULT");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(keyboardAtStart);
  });

  it("keeps the list and says why when a delete or a new default is refused", async () => {
    refused["DELETE /account/addresses/a2"] = "Can't delete now.";
    refused["PUT /account/addresses/a2/default"] = "Can't change it now.";
    show();
    await screen.findByText("9 Pike St");
    press("Make default: 9 Pike St");
    await screen.findByText("Can't change it now.");
    press("Delete 9 Pike St");
    press("Delete address");
    await screen.findByText("Can't delete now.");
    press("Cancel");
    screen.getByText("10 Jasper Ave");
    screen.getByText("9 Pike St");
  });

  it("makes another address the default", async () => {
    show();
    await screen.findByText("9 Pike St");
    stored = [
      { ...WORK, isDefault: true },
      { ...HOME, isDefault: false },
    ];
    press("Make default: 9 Pike St");
    await screen.findByRole("button", { name: "Make default: 10 Jasper Ave" });
    expect(sent()).toEqual([["PUT /account/addresses/a2/default", undefined]]);
    await waitFor(keyboardAtStart);
  });
});

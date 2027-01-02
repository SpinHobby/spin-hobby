import { act, cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { StoreEvent } from "../types";
import type { AdminData } from "./data";
import { EventsCard } from "./Events";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const OTHER: StoreEvent = {
  id: "other",
  name: "Example Fest",
  city: "Banff",
  start_date: null,
  end_date: null,
  booth_info: null,
  is_visible: true,
  sort_order: 0,
  is_confirmed: false,
};
const flash = vi.fn();
/** The requests sent, each answered by hand; the shop's answer to a new event is what was sent, with its id. */
let asked: {
  method: string;
  path: string;
  body: Record<string, unknown>;
  answer: () => Promise<void>;
  fail: (status?: number) => Promise<void>;
}[];
let made: number;
/** What the shop answers when the admin's data is read again. */
let inShop: StoreEvent[];

beforeEach(() => {
  asked = [];
  made = 0;
  inShop = [OTHER];
  vi.mocked(api).mockImplementation(((path: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : {};
    return new Promise<unknown>((resolve, reject) => {
      asked.push({
        method: init.method!,
        path,
        body,
        answer: () =>
          act(async () => {
            const id = `event-${++made}`;
            const { name, city, startDate, endDate, sortOrder } = body;
            const row = { name, city, start_date: startDate, end_date: endDate, sort_order: sortOrder, is_visible: true };
            resolve({ event: { ...row, id, booth_info: null, is_confirmed: false } });
          }),
        fail: (status = 0) => act(async () => reject(Object.assign(new Error("Try later"), { status }))),
      });
    });
  }) as typeof api);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function show() {
  function Screen() {
    const [data, setData] = useState({ events: [OTHER] } as AdminData);
    const [open, setOpen] = useState(true);
    return (
      <>
        <button onClick={() => setOpen(!open)}>Other screen</button>
        <button onClick={() => setData((d) => ({ ...d, events: inShop }))}>Read again</button>
        {open && <EventsCard ctx={{ data, setData, flash, reload: vi.fn() } as unknown as Ctx} />}
      </>
    );
  }
  render(<Screen />);
}
/** The last row's field. */
const field = (label: string, row = -1) => screen.getAllByLabelText<HTMLInputElement>(label).at(row)!;
const fill = (label: string, value: string, row = -1) => {
  const input = field(label, row);
  input.focus();
  fireEvent.change(input, { target: { value } });
  if (input.type !== "date") fireEvent.blur(input);
};
const addNamed = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: "+ Add event" }));
  fill("Event name", name);
};
const leave = () => fireEvent.click(screen.getByRole("button", { name: "Other screen" }));
const comeBack = leave;
const readAgain = () => fireEvent.click(screen.getByRole("button", { name: "Read again" }));
const sent = () => asked.map((r) => `${r.method} ${r.path}`);

describe("adding an event", () => {
  it("keeps the city being typed, and the cursor in it, when the name has been saved", async () => {
    show();
    addNamed("Otafest");
    const city = field("City");
    city.focus();
    fireEvent.change(city, { target: { value: "Calg" } });
    await asked[0].answer();
    expect(field("City")).toBe(city);
    expect(city.value).toBe("Calg");
    expect(document.activeElement).toBe(city);
    expect(screen.getByLabelText("Confirmed: Otafest")).toBeTruthy();
  });

  it("makes one event, and sends what was filled in meanwhile as one change", async () => {
    show();
    addNamed("Otafest");
    fill("City", "Calgary");
    fill("Start date", "2027-05-21");
    expect(sent()).toEqual(["POST /admin/events"]);
    await asked[0].answer();
    expect(sent()).toEqual(["POST /admin/events", "PUT /admin/events/event-1"]);
    expect(asked[1].body).toMatchObject({ name: "Otafest", city: "Calgary", startDate: "2027-05-21" });
    expect(field("Start date").value).toBe("2027-05-21");
    await asked[1].answer();
    expect(flash).toHaveBeenLastCalledWith("Event saved");
    fill("End date", "2027-05-23");
    expect(sent().at(-1)).toBe("PUT /admin/events/event-1");
    expect(asked[2].body).toMatchObject({ city: "Calgary", startDate: "2027-05-21", endDate: "2027-05-23" });
  });

  it("keeps a change made to another event meanwhile", async () => {
    show();
    addNamed("Otafest");
    fill("City", "Edmonton", 0);
    await asked[0].answer();
    fill("Start date", "2027-06-01", 0);
    await asked[1].answer();
    expect(asked[2]).toMatchObject({ path: "/admin/events/other", body: { city: "Edmonton", startDate: "2027-06-01" } });
  });

  it("tries again, once, at the next change after it could not be made", async () => {
    show();
    addNamed("Otafest");
    fill("City", "Calgary");
    await asked[0].fail();
    expect(flash).toHaveBeenCalledWith("Try later");
    expect(sent()).toHaveLength(1);
    expect(field("City").value).toBe("Calgary");
    fill("Start date", "2027-05-21");
    expect(sent()).toEqual(["POST /admin/events", "POST /admin/events"]);
    expect(asked[1].body).toMatchObject({ name: "Otafest", city: "Calgary", startDate: "2027-05-21" });
  });

  it("makes one event when the screen is left and opened again while it is being made", async () => {
    show();
    addNamed("Otafest");
    leave();
    comeBack();
    fill("City", "Calgary");
    const start = field("Start date");
    expect(sent()).toEqual(["POST /admin/events"]);
    await asked[0].answer();
    expect(field("Start date")).toBe(start); // the same row goes on
    fill("Start date", "2027-05-21");
    expect(sent()).toEqual(["POST /admin/events", "PUT /admin/events/event-1"]);
    await asked[1].answer();
    expect(sent().slice(2)).toEqual(["PUT /admin/events/event-1"]);
    expect(asked[2].body).toMatchObject({ name: "Otafest", city: "Calgary", startDate: "2027-05-21" });
  });

  it("stays on the screen, as typed, when the admin's data is read again while it is being made", async () => {
    show();
    addNamed("Otafest");
    const city = field("City");
    fireEvent.change(city, { target: { value: "Calg" } });
    readAgain();
    expect(field("City")).toBe(city);
    expect(city.value).toBe("Calg");
    fill("City", "Calgary");
    await asked[0].answer();
    expect(sent()).toEqual(["POST /admin/events", "PUT /admin/events/event-1"]);
    expect(asked[1].body).toMatchObject({ name: "Otafest", city: "Calgary" });
    expect(screen.getAllByLabelText("Event name")).toHaveLength(2);
  });

  it("shows once when the list read again already has it, or is read while another screen is open", async () => {
    show();
    addNamed("Otafest");
    leave();
    inShop = [OTHER, { ...OTHER, id: "event-1", name: "Otafest" }];
    readAgain();
    await asked[0].answer();
    comeBack();
    expect(screen.getAllByLabelText<HTMLInputElement>("Event name").map((x) => x.value)).toEqual(["Example Fest", "Otafest"]);

    addNamed("Banff Con");
    leave();
    inShop = [OTHER];
    readAgain();
    await asked[1].answer();
    comeBack();
    expect(field("Event name").value).toBe("Banff Con");
    fill("City", "Banff");
    expect(sent().at(-1)).toBe("PUT /admin/events/event-2");
  });

  it("waits, as typed, when the data is read again and it then could not be made", async () => {
    show();
    addNamed("Otafest");
    readAgain();
    await asked[0].fail();
    expect(field("Event name").value).toBe("Otafest");
    fill("City", "Calgary");
    expect(sent()).toEqual(["POST /admin/events", "POST /admin/events"]);
  });

  it("is one row again when its answer was lost but the list read again has it, and then saves to that event", async () => {
    show();
    addNamed("Otafest");
    await asked[0].fail();
    const city = field("City");
    city.focus();
    fireEvent.change(city, { target: { value: "Calg" } });
    inShop = [OTHER, { ...OTHER, id: "event-1", name: "Otafest", city: null }];
    readAgain();
    expect(screen.getAllByLabelText<HTMLInputElement>("Event name").map((x) => x.value)).toEqual(["Example Fest", "Otafest"]);
    expect(field("City")).toBe(city); // still being typed in
    expect(document.activeElement).toBe(city);
    expect(city.value).toBe("Calg");
    expect(sent()).toEqual(["POST /admin/events"]);
    fill("City", "Calgary");
    expect(sent()).toEqual(["POST /admin/events", "PUT /admin/events/event-1"]);
    await asked[1].answer();
    readAgain();
    expect(screen.getAllByLabelText("Event name")).toHaveLength(2);
  });

  it("sends what was filled in meanwhile when its answer was lost after the list was read again", async () => {
    show();
    addNamed("Otafest");
    fill("City", "Calgary");
    inShop = [OTHER, { ...OTHER, id: "event-1", name: "Otafest", city: null }];
    readAgain();
    await asked[0].fail();
    expect(screen.getAllByLabelText("Event name")).toHaveLength(2);
    expect(field("City").value).toBe("Calgary");
    expect(sent()).toEqual(["POST /admin/events", "PUT /admin/events/event-1"]);
    expect(asked[1].body).toMatchObject({ name: "Otafest", city: "Calgary" });
  });

  it("stays a row of its own next to an event of the same name that was there before, or when it was refused", async () => {
    show();
    addNamed("Example Fest");
    await asked[0].fail();
    readAgain();
    expect(screen.getAllByLabelText("Event name")).toHaveLength(2);

    addNamed("Otafest");
    await asked[1].fail(400);
    inShop = [OTHER, { ...OTHER, id: "event-9", name: "Otafest" }];
    readAgain();
    expect(screen.getAllByLabelText("Event name")).toHaveLength(4);
  });

  it("is not brought back by reading the data again once it was removed", async () => {
    show();
    addNamed("Otafest");
    fireEvent.click(screen.getByRole("button", { name: "Remove Otafest" }));
    inShop = [OTHER, { ...OTHER, id: "event-1", name: "Otafest" }];
    readAgain();
    await asked[0].answer();
    expect(sent().at(-1)).toBe("DELETE /admin/events/event-1");
    expect(screen.getAllByLabelText("Event name")).toHaveLength(1);
  });

  it("keeps what is changed in a saved event when the screen was left during its save", async () => {
    show();
    fill("City", "Edmonton", 0);
    leave();
    comeBack();
    fill("Start date", "2027-06-01", 0);
    await asked[0].answer();
    expect(asked[1].body).toMatchObject({ city: "Edmonton", startDate: "2027-06-01" });
  });

  it("removes one that is taken away while it is being made", async () => {
    show();
    addNamed("Otafest");
    fireEvent.click(screen.getByRole("button", { name: "Remove Otafest" }));
    expect(sent()).toEqual(["POST /admin/events"]);
    await asked[0].answer();
    await waitFor(() => expect(sent()).toEqual(["POST /admin/events", "DELETE /admin/events/event-1"]));
    expect(screen.getAllByLabelText("Event name")).toHaveLength(1);
  });
});

it("puts a refused Confirmed mark back to what the shop has", async () => {
  show();
  const mark = screen.getByLabelText<HTMLInputElement>("Confirmed: Example Fest");
  fireEvent.click(mark);
  expect(mark.checked).toBe(true);
  expect(asked[0].body).toMatchObject({ isConfirmed: true });
  await asked[0].fail();
  expect(mark.checked).toBe(false);
});

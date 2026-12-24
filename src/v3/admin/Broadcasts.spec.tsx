import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { BroadcastsScreen } from "./Broadcasts";
import type { Broadcast, BroadcastOverview } from "./broadcastData";

vi.mock("../../lib/api", () => ({ api: vi.fn(), apiFile: vi.fn() }));

const draft = (over: Partial<Broadcast> = {}): Broadcast => ({
  id: "b1",
  subject: "New this week",
  body: "Hello",
  productIds: [],
  status: "draft",
  stopReason: null,
  testedAt: null,
  startedAt: null,
  finishedAt: null,
  sent: 0,
  skipped: 0,
  failed: 0,
  waiting: 0,
  remaining: 0,
  ...over,
});

/** The API's list, which the fake server below changes as the real one would. */
let server: BroadcastOverview;
/** The next send is refused with this. */
let refusal: string | null;
const flash = vi.fn();
const posted = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([, init]) => init?.method)
    .map(([path, init]) => `${init?.method} ${path}${init?.body ? ` ${String(init.body)}` : ""}`);

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BroadcastsScreen flash={flash} />
    </QueryClientProvider>,
  );
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const openDraft = async () => fireEvent.click(await screen.findByText("New this week"));

beforeEach(() => {
  server = { off: null, recipients: 42, stopped: 0, roomNow: null, broadcasts: [draft()] };
  refusal = null;
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation(async (path, init) => {
    if (path.endsWith("/preview")) return { subject: "New this week", html: "<p>The whole email</p>", leftOut: ["GONE"] };
    if (!init?.method) return structuredClone(server);
    if (path.endsWith("/send") && refusal) throw new Error(refusal);
    const change: Partial<Broadcast> = path.endsWith("/test")
      ? { testedAt: "2026-12-23T18:00:00.000Z" }
      : path.endsWith("/send")
        ? { status: "sending", waiting: 42, remaining: 42 }
        : path.endsWith("/stop")
          ? { status: "stopped" }
          : { ...(JSON.parse(String(init.body)) as object), testedAt: null };
    const broadcast = { ...draft(), ...server.broadcasts[0], ...change };
    server.broadcasts = [broadcast];
    return { broadcast };
  });
});
afterEach(cleanup);

describe("Admin > Send news", () => {
  it("offers sending only after a test, and sends only after the number of people is confirmed", async () => {
    show();
    await screen.findByText(/42 people get it now/);
    await openDraft();
    expect(screen.queryByRole("button", { name: "Send…" })).toBeNull();
    fireEvent.click(await button("Send me a test"));
    fireEvent.click(await button("Send…"));

    const confirm = await screen.findByRole("dialog", { name: "Send to 42 people?" });
    expect(posted()).toEqual(["POST /admin/broadcasts/b1/test"]);
    fireEvent.click(within(confirm).getByRole("button", { name: "Send to 42 people" }));
    await button("Stop sending");
    expect(posted()[1]).toBe('POST /admin/broadcasts/b1/send {"recipients":42}');
  });

  it("asks with the number as it is when the button is pressed, and shows a refusal", async () => {
    server.broadcasts = [draft({ testedAt: "2026-12-23T18:00:00.000Z" })];
    show();
    await openDraft();
    server.recipients = 43;
    server.roomNow = 30;
    refusal = "The list has changed: this would now go to 44, not 43.";
    fireEvent.click(await button("Send…"));
    const confirm = await screen.findByRole("dialog", { name: "Send to 43 people?" });
    const limit = within(confirm).getByText(/The email limit has room for 30 now/);
    expect(limit.textContent).toMatch(/some room for emails shoppers asked for, such as restock alerts.*they wait for the next day too/);
    fireEvent.click(within(confirm).getByRole("button", { name: "Send to 43 people" }));
    await screen.findByText(refusal);
    expect(screen.queryByRole("dialog", { name: /Send to/ })).toBeNull();
  });

  it("asks for saving after a change, and for a new test after that", async () => {
    server.broadcasts = [draft({ testedAt: "2026-12-23T18:00:00.000Z" })];
    show();
    await openDraft();
    await button("Send…");
    fireEvent.change(screen.getByRole("textbox", { name: /Message/ }), { target: { value: "Hello again" } });
    expect(screen.queryByRole("button", { name: "Send…" })).toBeNull();
    fireEvent.click(await button("Save draft"));
    await button("Send me a test");
    expect(posted()).toEqual(['PUT /admin/broadcasts/b1 {"subject":"New this week","body":"Hello again","productIds":[]}']);
  });

  it("keeps a new email open after its first save, and shows it as it will arrive without letting it run anything", async () => {
    server.broadcasts = [];
    show();
    await screen.findByText(/42 people get it now/); // nothing can be written until the list has loaded
    fireEvent.click(await button("Write an email"));
    fireEvent.change(screen.getByRole("textbox", { name: /Subject/ }), { target: { value: "Hi" } });
    expect((await button("Save draft")).hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: /Message/ }), { target: { value: "There" } });
    fireEvent.click(await button("Save draft"));
    const frame = await screen.findByTitle("The email as it arrives");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toBe("<p>The whole email</p>");
    screen.getByText(/1 picked product is left out/);
    await button("Send me a test");
  });

  it("says how many confirmed people are left out for a later stop, and nothing when there are none", async () => {
    show();
    await screen.findByText(/42 people get it now/);
    expect(screen.queryByText(/left out/)).toBeNull();
    cleanup();
    server.stopped = 1;
    show();
    await screen.findByText(/1 person confirmed, then pressed a stop link in one of the shop's emails, so they are left out/);
  });

  it("keeps what is typed while a save is on its way, and asks to save it too", async () => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const respond = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, init) => {
      const result = await respond(path, init);
      if (init?.method === "PUT") await answered;
      return result;
    });
    show();
    await openDraft();
    const message = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Message/ });
    fireEvent.change(message, { target: { value: "Hello again" } });
    fireEvent.click(await button("Save draft"));
    await waitFor(() => expect(server.broadcasts[0].body).toBe("Hello again"));
    fireEvent.change(message, { target: { value: "Hello again, collectors" } });
    answer();
    await waitFor(async () => expect((await button("Save draft")).hasAttribute("disabled")).toBe(false));
    expect(message.value).toBe("Hello again, collectors");
  });

  it("asks before closing with unsaved words", async () => {
    show();
    await openDraft();
    fireEvent.change(screen.getByRole("textbox", { name: /Message/ }), { target: { value: "Half a thought" } });
    fireEvent.click(await button("Close"));
    fireEvent.click(await button("Keep writing"));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Message/ }).value).toBe("Half a thought");
    fireEvent.click(await button("Close"));
    fireEvent.click(await button("Close without saving"));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: /Message/ })).toBeNull());
  });

  it("with the server's switch off it says why, and neither a test nor a send can be pressed", async () => {
    server.off = "EMAIL_BROADCASTS is not on";
    server.broadcasts = [draft({ testedAt: "2026-12-23T18:00:00.000Z" })];
    show();
    await screen.findByText(/You can write and preview an email here/);
    await openDraft();
    expect((await button("Test again")).hasAttribute("disabled")).toBe(true);
    expect((await button("Send…")).hasAttribute("disabled")).toBe(true);
  });

  it("one that stopped by itself says why, and carries on with the people left after a new yes", async () => {
    server.broadcasts = [
      draft({ status: "stopped", stopReason: "3 emails in a row could not be sent.", sent: 10, failed: 3, waiting: 8, remaining: 7 }),
    ];
    show();
    await openDraft();
    await screen.findByText(/It stopped by itself: 3 emails in a row/);
    fireEvent.click(await button("Carry on…"));
    fireEvent.click(await button("Send to 7 people"));
    await waitFor(() => expect(posted()).toEqual(['POST /admin/broadcasts/b1/send {"recipients":7}']));
  });
});

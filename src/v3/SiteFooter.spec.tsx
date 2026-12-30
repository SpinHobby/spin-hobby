import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../lib/api";
import { queryClient } from "../lib/query";
import type { MailingListTerms } from "./email/signupTerms";
import SiteFooter from "./SiteFooter";

vi.mock("../lib/api", async (original) => ({ ...(await original<typeof import("../lib/api")>()), api: vi.fn() }));

const TERMS: MailingListTerms = { enabled: true, consent: { version: "v1", text: "Yes, email me about new arrivals and sales." } };

/** What the server answers when asked for the words; the footer's other reads (the logo's shop settings) fail, which it copes with. */
const serverSays = (terms: () => Promise<MailingListTerms>) =>
  vi
    .mocked(api)
    .mockImplementation(((path: string) => (path === "/mailing-list" ? terms() : Promise.reject(new Error("unused")))) as typeof api);
const timesAsked = () => vi.mocked(api).mock.calls.filter(([path]) => path === "/mailing-list").length;

const show = (path = "/about") =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <SiteFooter />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const footer = () => screen.queryByRole("contentinfo");
const form = () => screen.queryByRole("heading", { name: "New arrivals and sales by email" });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
});

describe("SiteFooter's email sign-up", () => {
  it("waits for the words of consent, then draws with the form in it", async () => {
    serverSays(() => Promise.resolve(TERMS));
    show();
    expect(footer()).toBeNull();
    await pass(0);
    expect(footer()).not.toBeNull();
    expect(form()).not.toBeNull();
    screen.getByText(TERMS.consent.text);
  });

  it("draws without the form while the server has joining switched off", async () => {
    serverSays(() => Promise.resolve({ ...TERMS, enabled: false }));
    show();
    await pass(0);
    expect(footer()).not.toBeNull();
    expect(form()).toBeNull();
  });

  it("draws without the form when the words can't be read, and doesn't ask again", async () => {
    serverSays(() => Promise.reject(new Error("Can't reach the shop server.")));
    show();
    await pass(0);
    expect(footer()).not.toBeNull();
    expect(form()).toBeNull();
    await pass(10_000);
    expect(timesAsked()).toBe(1);
  });

  it("draws after three seconds without an answer, and a late one never pushes the form in", async () => {
    let answer: (terms: MailingListTerms) => void = () => undefined;
    serverSays(() => new Promise((resolve) => (answer = resolve)));
    show();
    await pass(2999);
    expect(footer()).toBeNull();
    await pass(1);
    expect(footer()).not.toBeNull();
    answer(TERMS);
    await pass(0);
    expect(form()).toBeNull();
  });

  it("draws at once on a page that never shows the form, without asking for the words", () => {
    serverSays(() => Promise.resolve(TERMS));
    show("/order-status");
    expect(footer()).not.toBeNull();
    expect(form()).toBeNull();
    expect(timesAsked()).toBe(0);
  });

  it("stays without the form when, already on screen, it moves to a page that shows it", async () => {
    serverSays(() => Promise.resolve(TERMS));
    show("/order-status");
    fireEvent.click(screen.getByRole("link", { name: "About us" }));
    expect(footer()).not.toBeNull();
    await pass(0);
    expect(timesAsked()).toBe(1);
    expect(form()).toBeNull();
  });
});

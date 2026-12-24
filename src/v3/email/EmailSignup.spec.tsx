import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type ApiRequest } from "../../lib/api";
import { queryClient } from "../../lib/query";
import { EmailSignup } from "./EmailSignup";
import { TERMS_KEY, type MailingListTerms } from "./signupTerms";

vi.mock("../../lib/api", async (original) => ({ ...(await original<typeof import("../../lib/api")>()), api: vi.fn() }));

const TERMS: MailingListTerms = { enabled: true, consent: { version: "v1", text: "Yes, email me about new arrivals and sales." } };
const TRY_LATER = "We couldn't sign you up just now. Please try again in a few minutes.";

/** A refusal as src/lib/api.ts throws it: the message, the status and the server's answer. */
const refusal = (status: number, message: string, code?: string) => Object.assign(new Error(message), { status, payload: { code } });

/** What the server answers to a sign-up; a read gets `terms`. */
let answer: () => Promise<unknown>;
let terms: MailingListTerms;
const sent = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([, init]) => init?.method === "POST")
    .map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);

function show() {
  queryClient.setQueryData(TERMS_KEY, TERMS); // the footer draws the form only once it has the words (SiteFooter.spec.tsx)
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <EmailSignup source="content-page" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const emailBox = () => screen.getByRole("textbox", { name: /^Email/ });
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });
const press = () => fireEvent.click(screen.getByRole("button", { name: "Sign me up" }));

beforeEach(() => {
  terms = TERMS;
  answer = () => Promise.resolve({ success: true });
  vi.mocked(api).mockImplementation(((_path: string, init?: ApiRequest) =>
    init?.method === "POST" ? answer() : Promise.resolve(terms)) as typeof api);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

describe("EmailSignup", () => {
  it("sends the address with the words it was agreed to, then says to confirm from the inbox", async () => {
    show();
    type(emailBox(), " hana@example.com ");
    type(screen.getByRole("textbox", { name: "First name (optional)" }), "Hana");
    press();
    await screen.findByRole("heading", { name: "Check your inbox" });
    expect(sent()).toEqual([{ email: "hana@example.com", firstName: "Hana", source: "content-page", consentVersion: "v1" }]);
    const note = screen.getByRole("status");
    expect(note.textContent).toContain("You're not signed up until you click it.");
    await waitFor(() => expect(document.activeElement).toBe(note));
  });

  it("sends one sign-up however often the button is pressed before the answer", async () => {
    show();
    type(emailBox(), "hana@example.com");
    const form = emailBox().closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await screen.findByRole("heading", { name: "Check your inbox" });
    expect(sent()).toHaveLength(1);
  });

  it("passes on what only a bot fills in, so the server can drop it", async () => {
    const { container } = show();
    type(emailBox(), "bot@example.com");
    type(container.querySelector<HTMLInputElement>('input[name="website"]')!, "https://spam.example");
    press();
    await screen.findByRole("heading", { name: "Check your inbox" });
    expect(sent()[0]).toMatchObject({ website: "https://spam.example" });
  });

  it("stops an address that isn't one before anything is sent, with the cursor back in the box", () => {
    show();
    type(emailBox(), "hana@example");
    press();
    screen.getByText("Enter an email address like name@example.com.");
    expect(emailBox().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(emailBox());
    expect(sent()).toHaveLength(0);
  });

  it.each([
    ["by its code, whatever the words", refusal(400, "That address can't get mail.", "EMAIL_INVALID")],
    ["by the words of an older server, which sends no code", refusal(400, "Enter a valid email address.")],
  ])("shows the server's refusal of the address at the email box: %s", async (_how, error) => {
    answer = () => Promise.reject(error);
    show();
    type(emailBox(), "hana@example.c0m");
    press();
    await screen.findByText("Enter an email address like name@example.com.");
    expect(document.activeElement).toBe(emailBox());
    expect(screen.queryByText(TRY_LATER)).toBeNull();
  });

  it.each([
    ["too many tries", refusal(429, "Too many requests"), "Too many tries from here. Please wait a few minutes and try again."],
    ["a field the shopper never sees", refusal(400, "source must be one of: footer, content-page"), TRY_LATER],
    ["another refusal that happens to say email", refusal(400, "source must be one of: email, footer", "SOURCE_INVALID"), TRY_LATER],
    ["a server error", refusal(500, "Internal server error"), TRY_LATER],
    ["no answer", refusal(0, "Can't reach the shop server."), TRY_LATER],
  ])("says in plain words why it failed and keeps the address: %s", async (_why, error, words) => {
    answer = () => Promise.reject(error);
    show();
    type(emailBox(), "hana@example.com");
    press();
    expect((await screen.findByRole("alert")).textContent).toBe(words);
    expect((emailBox() as HTMLInputElement).value).toBe("hana@example.com");
  });

  it("reads the words again when they changed meanwhile, and the next try agrees to the new ones", async () => {
    show();
    terms = { enabled: true, consent: { version: "v2", text: "Yes, email me about sales." } };
    answer = () => Promise.reject(refusal(409, "The wording changed.", "CONSENT_CHANGED"));
    type(emailBox(), "hana@example.com");
    press();
    expect((await screen.findByRole("alert")).textContent).toContain("The wording below was just updated.");
    await screen.findByText(terms.consent.text);
    answer = () => Promise.resolve({ success: true });
    press();
    await waitFor(() => expect(sent().map((s) => s.consentVersion)).toEqual(["v1", "v2"]));
  });
});

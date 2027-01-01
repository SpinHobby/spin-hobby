import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { RequestsScreen } from "./Requests";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", async (original) => ({ ...(await original<object>()), api: vi.fn() }));

const ITEM = {
  productId: "p1",
  name: "Sold Figure",
  image: null,
  status: "sold",
  count: 10,
  latestAt: "2026-12-20T18:00:00Z",
  requests: [],
};

/** Answers everyone waiting for the item and returns the message that follows the server's `answer`. */
const reply = async (answer: object) => {
  vi.mocked(api).mockImplementation((path) => Promise.resolve(String(path).endsWith("/answer") ? answer : { items: [ITEM] }));
  const flash = vi.fn();
  render(<RequestsScreen ctx={{ flash, data: { products: [] } } as unknown as Ctx} />);
  fireEvent.click(await screen.findByRole("button", { name: "Could not find it" }));
  await waitFor(() => expect(flash).toHaveBeenCalledOnce());
  return flash.mock.calls[0][0];
};

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("answering a request for a sold item", () => {
  it("says how many shoppers were emailed, also with an older server that counts nothing else", async () => {
    expect(await reply({ sent: 1, failed: 0, unsure: 0 })).toBe("Emailed 1 shopper");
    cleanup();
    expect(await reply({ sent: 8 })).toBe("Emailed 8 shoppers");
  });

  it("says which emails did not go out, or may not have arrived", async () => {
    expect(await reply({ sent: 8, failed: 1, unsure: 1 })).toBe("Emailed 8 shoppers · 1 not sent, still waiting · 1 may not have arrived");
  });
});

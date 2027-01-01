import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { EmailUsage } from "./EmailUsage";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const show = async (more: object) => {
  vi.mocked(api).mockResolvedValue({
    transport: "resend",
    today: 3,
    month: 40,
    dailyLimit: 100,
    monthlyLimit: 3000,
    waiting: { total: 0, byKind: { code: 0, order: 0, welcome: 0, news: 0 }, oldestAt: null },
    ...more,
  });
  render(<EmailUsage />);
  await screen.findByText("No emails waiting.");
  return screen.queryByText(/could not be delivered/)?.textContent;
};

beforeEach(() => vi.mocked(api).mockReset());
afterEach(cleanup);

describe("emails that were given up, on the dashboard", () => {
  it("are counted when there are any", async () => {
    expect(await show({ failed: 2 })).toBe("2 could not be delivered in the last 30 days (the address was refused).");
  });

  it("are not mentioned when there are none, or by an older server that does not count them", async () => {
    expect(await show({ failed: 0 })).toBeUndefined();
    cleanup();
    expect(await show({})).toBeUndefined();
  });
});

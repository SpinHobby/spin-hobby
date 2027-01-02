import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ServerState } from "./lib/serverStatus";
import { ServerStatus } from "./ServerStatus";

const server = vi.hoisted(() => ({ state: "slow" as ServerState, since: null as number | null }));
vi.mock("./lib/serverStatus", () => ({ serverState: () => ({ ...server }), onServerState: () => () => undefined }));

beforeEach(() => {
  vi.useFakeTimers();
  server.state = "slow";
  server.since = Date.now();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = (seconds: number) => act(() => vi.advanceTimersByTime(seconds * 1000));
/** The banner's words without the parts hidden from screen readers. */
function read() {
  const banner = screen.getByRole("status").cloneNode(true) as HTMLElement;
  for (const el of banner.querySelectorAll("[aria-hidden='true'], style")) el.remove();
  return banner.textContent;
}

it("counts the seconds on screen without changing what a screen reader is told, until the wait is long", () => {
  render(<ServerStatus />);
  const words = read();
  expect(words).toBeTruthy();
  for (const [more, total] of [
    [1, 1],
    [2, 3],
    [10, 13],
  ]) {
    wait(more);
    expect(screen.getByText(`${total}s`).getAttribute("aria-hidden")).toBe("true");
    expect(read()).toBe(words);
  }
  wait(80);
  const long = read();
  expect(long).not.toBe(words);
  wait(5);
  expect(read()).toBe(long);
});

it("shows nothing while the server answers", () => {
  server.state = "ok";
  server.since = null;
  const { container } = render(<ServerStatus />);
  expect(container.innerHTML).toBe("");
});

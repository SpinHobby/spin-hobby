import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { SetupChecklist, type Setup } from "./SetupChecklist";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const item = (key: string, state: Setup["groups"][number]["items"][number]["state"], more = {}) => ({
  key,
  title: `Title of ${key}`,
  state,
  says: `How ${key} stands.`,
  fix: state === "ok" ? "" : `Step for ${key}.`,
  where: `Place of ${key}`,
  ...more,
});
const SETUP: Setup = {
  environment: "live",
  environmentSays: "These are the settings of the live shop.",
  groups: [
    { key: "alerts", title: "Alerts", items: [item("owners", "ok"), item("recovery", "missing")] },
    { key: "square", title: "Square", items: [item("sync", "missing"), item("subscriptions", "check")] },
    { key: "optional", title: "Optional features", items: [item("sales", "off")] },
  ],
};
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SetupChecklist />
    </QueryClientProvider>,
  );
const fold = (name: string) => screen.getByText(name).closest("details")!;

beforeEach(() => void vi.mocked(api).mockReset());
afterEach(cleanup);

describe("Server checklist in Settings", () => {
  it("lists what to fix first, with the cost, the step and the place, and folds the rest", async () => {
    vi.mocked(api).mockResolvedValue(SETUP);
    show();
    const first = within(await screen.findByRole("region", { name: "To fix first" }));
    expect(api).toHaveBeenCalledWith("/admin/ops/setup");
    expect(screen.getByText("To fix first (2)")).toBeTruthy();
    expect(screen.getByText(/settings of the live shop/)).toBeTruthy();
    expect(first.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Title of recoveryHow recovery stands.Step for recovery.Where: Place of recovery",
      "Title of syncHow sync stands.Step for sync.Where: Place of sync",
    ]);
    for (const [name, key] of [
      ["To look at yourself (1)", "subscriptions"],
      ["Off or not needed here (1)", "sales"],
      ["Fine (1)", "owners"],
    ]) {
      expect(fold(name).open).toBe(false);
      expect(within(fold(name)).getByText(`How ${key} stands.`)).toBeTruthy();
    }
    expect(within(fold("Fine (1)")).queryByText(/Where:/)).toBeNull();
  });

  it("says so when nothing needs fixing", async () => {
    vi.mocked(api).mockResolvedValue({ ...SETUP, groups: [{ key: "a", title: "Alerts", items: [item("owners", "ok")] }] });
    show();
    expect(await screen.findByText("Nothing to fix.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "To fix first" })).toBeNull();
    expect(screen.queryByText(/To look at yourself/)).toBeNull();
  });

  it("shows that it is loading, and checks again when asked", async () => {
    let answer!: (setup: Setup) => void;
    vi.mocked(api).mockReturnValueOnce(new Promise<Setup>((done) => (answer = done)));
    show();
    expect(screen.getByText("Checking the server's settings…")).toBeTruthy();
    answer(SETUP);
    await screen.findByText("To fix first (2)");
    vi.mocked(api).mockResolvedValueOnce({ ...SETUP, groups: SETUP.groups.slice(0, 1) });
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("To fix first (1)")).toBeTruthy();
    vi.mocked(api).mockRejectedValueOnce(new Error("down"));
    fireEvent.click(await screen.findByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Couldn't check again/)).toBeTruthy();
    expect(screen.getByText("To fix first (1)")).toBeTruthy();
  });

  it("is not there on a server without the list, and says so when it cannot load", async () => {
    vi.mocked(api).mockRejectedValue(Object.assign(new Error("Not found"), { status: 404 }));
    const { container } = show();
    await waitFor(() => expect(container.innerHTML).toBe(""));
    cleanup();
    vi.mocked(api).mockRejectedValue(new Error("down"));
    show();
    expect(await screen.findByText(/Couldn't load the checklist/)).toBeTruthy();
  });
});

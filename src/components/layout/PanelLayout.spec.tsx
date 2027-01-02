import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PanelLayout } from "./PanelLayout";

const TABS = [
  { key: "orders", label: "Orders" },
  { key: "profile", label: "Profile" },
];

function openMenu(onSelect = vi.fn()) {
  render(
    <PanelLayout tabs={TABS} active="orders" onSelect={onSelect} title="Orders">
      content
    </PanelLayout>,
  );
  const burger = screen.getByRole("button", { name: "Open menu" });
  burger.focus();
  fireEvent.click(burger);
  return { burger, onSelect };
}

afterEach(cleanup);

describe("PanelLayout's own class", () => {
  it("is on the outermost element when a page gives one, and nothing is added without", () => {
    const panel = (className?: string) => (
      <PanelLayout tabs={TABS} active="orders" onSelect={vi.fn()} title="Orders" className={className}>
        content
      </PanelLayout>
    );
    const { container, rerender } = render(panel("acct-page"));
    expect(container.firstElementChild?.className).toBe("sh ui-panel acct-page");

    rerender(panel());
    expect(container.firstElementChild?.className).toBe("sh ui-panel");
  });
});

describe("PanelLayout's menu on a phone", () => {
  it("is a dialog only while it is open, and Escape gives focus back to the menu button", async () => {
    const { burger } = openMenu();
    expect(screen.getByRole("dialog", { name: "Menu" }).contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(burger));
  });

  it("closes when a tab is chosen", () => {
    const { onSelect } = openMenu();

    fireEvent.click(screen.getByRole("button", { name: "Profile" }));

    expect(onSelect).toHaveBeenCalledWith("profile");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

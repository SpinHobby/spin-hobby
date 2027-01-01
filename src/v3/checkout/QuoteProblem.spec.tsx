import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuoteProblem } from "./QuoteProblem";

const sold = { variationId: "var-1", code: "SOLD_OUT", message: "Figure just sold out." };
const fewer = { variationId: "var-2", code: "LOW_STOCK", message: "Only 1 of Keychain is left." };

function show(problem: { codeOff?: string; optionGone?: string; warnings?: (typeof sold)[]; error?: string }) {
  const onUpdate = vi.fn();
  const onRetry = vi.fn();
  render(
    <QuoteProblem
      id="why"
      codeOff={problem.codeOff ?? ""}
      optionGone={problem.optionGone ?? ""}
      warnings={problem.warnings ?? []}
      error={problem.error ?? ""}
      onUpdate={onUpdate}
      onRetry={onRetry}
    />,
  );
  return { onUpdate, onRetry };
}

afterEach(cleanup);

describe("QuoteProblem", () => {
  it("shows nothing when the quote is fine", () => {
    show({});
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lists every warning in one alert, with Update my cart", () => {
    const { onUpdate, onRetry } = show({ warnings: [sold, fewer] });
    const box = screen.getByRole("alert"); // throws if there were two
    expect(box.id).toBe("why");
    expect(box.textContent).toContain(sold.message);
    expect(box.textContent).toContain(fewer.message);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Update my cart" }));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("says a code was taken off with no button of its own, and beside what else changed", () => {
    show({ codeOff: "The code TEN has been taken off." });
    expect(screen.getByRole("alert").textContent).toBe("The code TEN has been taken off.");
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();

    show({ codeOff: "The code TEN has been taken off.", warnings: [sold] });
    const box = screen.getByRole("alert");
    expect(box.textContent).toContain("The code TEN has been taken off.");
    expect(box.textContent).toContain(sold.message);
  });

  it("says that the delivery option chosen went, in one alert with a code that was taken off", () => {
    const gone = "Xpresspost isn't offered for this order any more.";
    show({ optionGone: gone, codeOff: "The code TEN has been taken off." });
    const box = screen.getByRole("alert");
    expect(box.textContent).toContain(gone);
    expect(box.textContent).toContain("The code TEN has been taken off.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows a failed price check in one alert, with Try again", () => {
    const { onUpdate, onRetry } = show({ error: "Can't reach the shop." });
    expect(screen.getByRole("alert").textContent).toContain("Can't reach the shop.");
    expect(screen.queryByRole("button", { name: "Update my cart" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

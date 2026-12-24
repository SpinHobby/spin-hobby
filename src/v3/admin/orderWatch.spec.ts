import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { linkedOrderId, takeLinkedOrder, useOrderLinkChanges } from "./orderWatch";

const at = (hash: string) => window.history.replaceState(null, "", `/admin${hash}`);
beforeEach(() => sessionStorage.clear());
afterEach(() => at(""));

describe("an order's address", () => {
  it("names the order, once for the Orders screen that opens it", () => {
    at("#Orders/1234");
    expect(linkedOrderId()).toBe(1234);
    at("#Orders");
    expect(takeLinkedOrder()).toBe(1234);
    expect(takeLinkedOrder()).toBeNull();
  });

  it("reads an encoded slash too, and nothing from another screen's address", () => {
    at("#Catalog%20health");
    expect(linkedOrderId()).toBeNull();
    at("#Orders%2F1234");
    expect(linkedOrderId()).toBe(1234);
  });

  it("takes an address that cannot be decoded as no order, instead of breaking the admin", () => {
    at("#%E0%A4");
    expect(linkedOrderId()).toBeNull();
  });

  it("tells an open admin of an order's address put in the bar, and ignores one that cannot be decoded", () => {
    const failed = vi.fn((e: ErrorEvent) => e.preventDefault());
    window.addEventListener("error", failed);
    const onLink = vi.fn();
    const { unmount } = renderHook(() => useOrderLinkChanges(onLink));
    at("#%E0%A4");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(onLink).not.toHaveBeenCalled();
    at("#Orders/1234");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(onLink).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
    unmount();
    window.removeEventListener("error", failed);
  });
});

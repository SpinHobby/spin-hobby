import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PayPalPay } from "./Payments";

afterEach(() => {
  cleanup();
  document.head.querySelectorAll("script").forEach((s) => s.remove());
  vi.unstubAllGlobals();
});

describe("PayPal's buttons, drawn by the real @paypal/react-paypal-js", () => {
  interface Drawn {
    onInit: (data: object, actions: object) => void;
    onClick: (data: object, actions: object) => unknown;
    createOrder: () => Promise<string>;
    onApprove: (data: { orderID: string }) => Promise<void>;
    onCancel: () => void;
    onError: (error: Error) => void;
  }

  it("are drawn once however often paying goes off and on, and always call the latest callbacks", async () => {
    const drawn: Drawn[] = [];
    const close = vi.fn(() => Promise.resolve());
    const Buttons = (options: Drawn) => {
      drawn.push(options);
      return { isEligible: () => true, render: () => Promise.resolve(), close };
    };
    const callbacks = () => ({
      onPress: vi.fn(() => true),
      createOrder: vi.fn(() => Promise.resolve("PAYPAL-1")),
      onApprove: vi.fn(() => Promise.resolve()),
      onCancel: vi.fn(),
      onError: vi.fn(),
    });
    const show = (disabled: boolean, on: ReturnType<typeof callbacks>) => (
      <PayPalPay clientId="test-client" disabled={disabled} charging={false} {...on} />
    );
    const first = callbacks();
    const page = render(show(true, first));
    const script = await waitFor(() => {
      const found = document.head.querySelector<HTMLScriptElement>('script[src*="paypal.com"]');
      if (!found) throw new Error("PayPal's script was not asked for");
      return found;
    });
    vi.stubGlobal("paypal", { Buttons });
    act(() => void script.dispatchEvent(new Event("load")));
    await waitFor(() => expect(drawn).toHaveLength(1));
    const buttons = drawn[0]!;
    const init = { enable: vi.fn(() => Promise.resolve()), disable: vi.fn(() => Promise.resolve()) };
    act(() => buttons.onInit({}, init));
    expect(init.disable).toHaveBeenCalledTimes(1);
    const press = () => buttons.onClick({}, { resolve: () => "opens", reject: () => "stays closed" });
    expect(press()).toBe("stays closed");

    for (const disabled of [false, true, false, true]) page.rerender(show(disabled, callbacks()));
    expect(press()).toBe("stays closed");
    const latest = callbacks();
    page.rerender(show(false, latest));
    expect(init.enable).toHaveBeenCalledTimes(3);
    expect(press()).toBe("opens");
    await expect(buttons.createOrder()).resolves.toBe("PAYPAL-1");
    await buttons.onApprove({ orderID: "PAYPAL-1" });
    buttons.onCancel();
    buttons.onError(new Error("Window lost."));

    expect(latest.onPress).toHaveBeenCalledTimes(1);
    expect(latest.createOrder).toHaveBeenCalledTimes(1);
    expect(latest.onApprove).toHaveBeenCalledWith("PAYPAL-1");
    expect(latest.onCancel).toHaveBeenCalledTimes(1);
    expect(latest.onError).toHaveBeenCalledWith("Window lost.");
    for (const old of Object.values(first)) expect(old).not.toHaveBeenCalled();
    expect(drawn).toHaveLength(1);
    expect(close).not.toHaveBeenCalled();
  });
});

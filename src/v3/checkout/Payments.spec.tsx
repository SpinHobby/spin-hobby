import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PayPalPay, SquarePay, type CheckoutConfig } from "./Payments";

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

describe("Square's pay button", () => {
  it("says that the totals are being worked out while that is all it waits for", async () => {
    const card = { attach: () => Promise.resolve(), tokenize: vi.fn(), destroy: () => Promise.resolve() };
    const none = () => Promise.reject(new Error("not here"));
    const payments = { card: () => Promise.resolve(card), paymentRequest: () => ({ update: vi.fn() }), applePay: none, googlePay: none };
    vi.stubGlobal("Square", { payments: () => payments });
    const config = { provider: "square", squareEnv: "sandbox", squareApplicationId: "app", squareLocationId: "place" } as CheckoutConfig;
    const pay = vi.fn(() => Promise.resolve());
    const billing = { givenName: "", familyName: "", email: "", countryCode: "CA", city: "", postalCode: "", addressLines: [] };
    const onError = vi.fn();
    const show = (repricing: boolean) => (
      <SquarePay
        config={config}
        disabled={repricing}
        repricing={repricing}
        amountLabel="$58.99"
        amountCents={5899}
        billing={billing}
        pay={pay}
        onError={onError}
      />
    );
    const page = render(show(false));
    const script = await waitFor(() => document.head.querySelector('script[src*="squarecdn"]')!);
    act(() => void script.dispatchEvent(new Event("load")));
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Pay $58.99" });
    await waitFor(() => expect(button.disabled).toBe(false));

    page.rerender(show(true));
    expect(button.textContent).toBe("Updating totals…");
    fireEvent.click(button);
    page.rerender(show(false));
    expect(button.textContent).toBe("Pay $58.99");
    expect(button.disabled).toBe(false);
    expect(pay).not.toHaveBeenCalled();
  });
});

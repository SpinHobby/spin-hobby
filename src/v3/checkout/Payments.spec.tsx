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

describe("Square's card form, when its script is slow or fails to load", () => {
  const scripts = () => [...document.head.querySelectorAll('script[src*="squarecdn"]')];
  const end = (how: "load" | "error") => act(async () => void scripts().at(-1)!.dispatchEvent(new Event(how)));
  const arrives = () => {
    const none = () => Promise.reject(new Error("not here"));
    const card = { attach: () => Promise.resolve(), tokenize: vi.fn(), destroy: () => Promise.resolve() };
    const payments = { card: () => Promise.resolve(card), paymentRequest: () => ({ update: vi.fn() }), applePay: none, googlePay: none };
    vi.stubGlobal("Square", { payments: () => payments });
    return end("load");
  };
  const config = { provider: "square", squareEnv: "sandbox", squareApplicationId: "app", squareLocationId: "place" } as CheckoutConfig;
  const billing = { givenName: "", familyName: "", email: "", countryCode: "CA", city: "", postalCode: "", addressLines: [] };
  const open = (onError: (message: string) => void, settings = config) =>
    render(
      <SquarePay
        config={settings}
        disabled={false}
        repricing={false}
        amountLabel="$58.99"
        amountCents={5899}
        billing={billing}
        pay={() => Promise.resolve()}
        onError={onError}
      />,
    );
  const payable = () => waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Pay $58.99" }).disabled).toBe(false));
  const again = () => screen.queryByRole("button", { name: "Try again" });

  it("waits for the same download when checkout is left and opened again before it came", async () => {
    const onError = vi.fn();
    open(onError).unmount();
    open(onError);
    await act(async () => undefined);
    expect(scripts()).toHaveLength(1);
    await arrives();
    await payable();
    expect(onError).not.toHaveBeenCalled();
  });

  it("offers to try again after a failed download, which downloads it once more", async () => {
    const onError = vi.fn();
    open(onError);
    await end("error");
    expect(onError).toHaveBeenLastCalledWith("Couldn't load the payment form.");
    expect(scripts()).toHaveLength(0);
    fireEvent.click(again()!);
    expect(onError).toHaveBeenLastCalledWith("");
    expect(again()).toBeNull();
    expect(scripts()).toHaveLength(1);
    await arrives();
    await payable();
  });

  it("downloads it again the next time checkout is opened after a failure", async () => {
    const first = open(vi.fn());
    const [failed] = scripts();
    await end("error");
    first.unmount();
    open(vi.fn());
    await act(async () => undefined);
    expect(scripts()).toHaveLength(1);
    expect(scripts()[0]).not.toBe(failed);
    await arrives();
    await payable();
  });

  it("doesn't offer to try again when the shop has no card payments set up", async () => {
    const onError = vi.fn();
    open(onError, { ...config, squareApplicationId: null });
    await act(async () => undefined);
    expect(onError).toHaveBeenCalledWith("Card payments aren't configured yet.");
    expect(again()).toBeNull();
  });
});

describe("Square's pay button and the bank's check", () => {
  const config = { provider: "square", squareEnv: "sandbox", squareApplicationId: "app", squareLocationId: "place" } as CheckoutConfig;
  const billing = {
    givenName: "Hana",
    familyName: "Sato",
    email: "hana@example.com",
    countryCode: "CA",
    city: "Calgary",
    postalCode: "T2G 0K6",
    addressLines: ["100 8 Ave SE"],
  };
  type Token = { sourceId: string; verificationToken?: string };

  /** Presses Pay with this answer from the bank's check, and returns what checkout was given for the card. */
  async function press(verifyBuyer: (token: string, details: unknown) => Promise<{ token?: string } | undefined>) {
    const none = () => Promise.reject(new Error("not here"));
    const card = {
      attach: () => Promise.resolve(),
      tokenize: () => Promise.resolve({ status: "OK", token: "card-token" }),
      destroy: () => Promise.resolve(),
    };
    const payments = {
      card: () => Promise.resolve(card),
      paymentRequest: () => ({ update: vi.fn() }),
      applePay: none,
      googlePay: none,
      verifyBuyer,
    };
    vi.stubGlobal("Square", { payments: () => payments });
    const given: { token?: Token; error?: Error } = {};
    const pay = (tokenize: (amountCents: number) => Promise<Token>) =>
      tokenize(5899).then(
        (token) => void (given.token = token),
        (error: Error) => void (given.error = error),
      );
    render(
      <SquarePay
        config={config}
        disabled={false}
        repricing={false}
        amountLabel="$58.99"
        amountCents={5899}
        billing={billing}
        pay={pay}
        onError={vi.fn()}
      />,
    );
    act(() => void document.head.querySelector('script[src*="squarecdn"]')?.dispatchEvent(new Event("load")));
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Pay $58.99" });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(given.token ?? given.error).toBeDefined());
    await waitFor(() => expect(button.disabled).toBe(false)); // it can be pressed again
    return given;
  }

  it("hands over no card when the check is not completed, and says that nothing was charged", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const given = await press(() => Promise.reject(new Error("Verification cancelled")));
    expect(given.token).toBeUndefined();
    expect(given.error?.message).toBe("Your bank's check wasn't completed, so you haven't been charged. Try again, or use another card.");
    expect(warn).toHaveBeenCalledWith("Square verifyBuyer:", "Error", "Verification cancelled");
    warn.mockRestore();
  });

  it("passes the check's token on, with the amount and the billing details it was asked about", async () => {
    const verifyBuyer = vi.fn(() => Promise.resolve({ token: "verified" }));
    expect((await press(verifyBuyer)).token).toEqual({ sourceId: "card-token", verificationToken: "verified" });
    expect(verifyBuyer).toHaveBeenCalledWith("card-token", {
      amount: "58.99",
      currencyCode: "CAD",
      intent: "CHARGE",
      billingContact: billing,
    });
  });

  it("goes on without a token when the check answers that this card needs none", async () => {
    expect((await press(() => Promise.resolve(undefined))).token).toEqual({ sourceId: "card-token", verificationToken: undefined });
  });
});

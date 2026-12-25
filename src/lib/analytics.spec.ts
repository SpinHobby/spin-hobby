import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({ API_URL: "https://api.example.test" }));

const send = vi.fn(async (_url: string, _init: RequestInit) => new Response());
/** The body of each batch of steps sent. */
const batches = () => send.mock.calls.map(([, init]) => JSON.parse(String(init.body)));

/** The site opening in a tab with only these flags on; a new copy of the module each time, as on a page load. */
async function open(...on: string[]) {
  vi.resetModules();
  const features = await import("../features");
  vi.spyOn(features, "isOn").mockImplementation((feature) => on.includes(feature));
  const analytics = await import("./analytics");
  analytics.startAnalytics();
  return analytics;
}
const leave = () => window.dispatchEvent(new Event("pagehide"));

beforeEach(() => {
  sessionStorage.clear();
  send.mockClear();
  vi.stubGlobal("fetch", send);
  vi.stubEnv("VITE_ANALYTICS_IN_DEV", "1"); // counting is off in npm run dev, and so in tests
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("traffic tests in the step counts", () => {
  it("sends and keeps nothing about tests with both flags off", async () => {
    const { track } = await open();
    track("product_view", "item-1");
    leave();
    const [batch] = batches();
    expect(batch.events).toEqual([{ name: "visit" }, { name: "product_view", productId: "item-1" }]);
    expect(Object.keys(batch)).toEqual(["events", "source"]);
    expect(Object.keys({ ...sessionStorage }).filter((key) => key.includes("test"))).toEqual([]);
  });

  it("sends the tab's version with its visit, and the same one after a reload", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9);
    await open("testBannerRotation");
    leave();
    vi.spyOn(Math, "random").mockReturnValue(0.1);
    const { track } = await open("testBannerRotation");
    track("add_to_cart", "item-1");
    leave();
    expect(batches().map((b) => [b.events[0].name, b.tests])).toEqual([
      ["visit", { banner_rotation: "b" }],
      ["add_to_cart", { banner_rotation: "b" }],
    ]);
  });

  it("does not start the box art test, which waits for the store settings", async () => {
    await open("testBoxArt");
    leave();
    expect(batches()[0]).not.toHaveProperty("tests");
  });

  it("counts nothing from a browser that asks not to be tracked", async () => {
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { doNotTrack: "1" }));
    const { track } = await open("testBannerRotation", "testBoxArt");
    track("product_view", "item-1");
    leave();
    expect(send).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });
});

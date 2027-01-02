import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, configure, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { filtersFromShortcut } from "./catalog";
import { CatalogHealthScreen } from "./CatalogHealth";
import { knownProblems, leftOutText, problemCsv, type CatalogHealth, type HealthItem, type HealthProblem } from "./catalogHealthData";
import type { Ctx } from "./Screens";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));
configure({ asyncUtilTimeout: 20_000 }); // the page may be slow to answer on a busy computer
vi.setConfig({ testTimeout: 60_000 });

const item = (over: Partial<HealthItem> = {}): HealthItem => ({
  id: "ITEM1",
  name: "Rem figure",
  category: "Figures",
  series: "Re:Zero",
  priceCents: 20000,
  units: 2,
  valueCents: 40000,
  photos: 1,
  source: "square",
  ...over,
});
const problem = (key: string, items: HealthItem[], owner: "shop" | "square" = "shop") =>
  ({
    key,
    owner,
    count: items.length,
    units: items.reduce((n, i) => n + i.units, 0),
    valueCents: items.reduce((n, i) => n + i.valueCents, 0),
    items,
  }) as HealthProblem;

const report = (over: Partial<CatalogHealth> = {}): CatalogHealth => ({
  success: true,
  products: 12,
  units: 20,
  valueCents: 500000,
  problems: [problem("noPhoto", [item()], "square"), problem("zeroPrice", [], "square")],
  google: {
    reach: 9,
    leftOut: 3,
    noPhoto: 2,
    noPrice: 2,
    neither: 1,
    withoutBarcode: 4,
    problems: [
      problem("valuableThin", [item({ thin: ["photos", "description"], descriptionLength: 66 })], "square"),
      problem("noBarcode", [item({ id: "NOCODE1", name: "Miku figure" })]),
      problem("badBarcode", [item({ barcode: "4580416940253", barcodeIssue: "checkDigit" })]),
      problem("noMaker", []),
      problem("conditionGuess", [item({ conditionGuess: { label: "Open box", matched: "open box", field: "boxCondition" } })]),
    ],
  },
  ...over,
});

const go = vi.fn();
const show = (answer: CatalogHealth) => {
  vi.mocked(api).mockResolvedValue(answer);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CatalogHealthScreen ctx={{ go, flash: vi.fn() } as unknown as Ctx} />
    </QueryClientProvider>,
  );
};
const group = (name: string) => screen.findByRole("region", { name });
const choose = async (label: RegExp) => fireEvent.click(within(await group("Google Shopping")).getByRole("button", { name: label }));

beforeEach(() => go.mockReset());
afterEach(cleanup);

describe("Catalog health", () => {
  it("separates what cannot be sold or found from Google Shopping, and sums Google up", async () => {
    show(report());
    const google = await group("Google Shopping");
    expect(google.textContent).toContain("9 of 12 items for sale reach Google Shopping.");
    expect(google.textContent).toContain("3 are left out: 2 have no photo, 2 have no price, 1 of them has neither.");
    expect(google.textContent).toContain("4 of those that reach it go without a usable barcode (none, or one that is not valid).");
    expect(within(google).queryByText("No photo")).toBeNull();
    expect(within(await group("Cannot be sold or found")).getAllByText(/^No photo/).length).toBeGreaterThan(0);
  });

  it("says what to look at for each Google problem", async () => {
    show(report());
    await choose(/^Over \$150, too little shown · 1/);
    expect(screen.getByText("1 photo, description of 66 characters")).toBeTruthy();
    await choose(/^Barcode not valid · 1/);
    expect(screen.getByText("Last digit does not add up")).toBeTruthy();
    await choose(/^Condition only guessed · 1/);
    expect(screen.getByText(/It says “open box”\. To set: box condition/)).toBeTruthy();
  });

  it("links to both Photos and Descriptions for a valuable item shown too little", async () => {
    show(report());
    await choose(/^Over \$150, too little shown · 1/);
    fireEvent.click(screen.getByRole("button", { name: "Open Photos" }));
    expect(go).toHaveBeenLastCalledWith("Photos");
    fireEvent.click(screen.getByRole("button", { name: "Open Descriptions" }));
    expect(go).toHaveBeenLastCalledWith("Descriptions");
  });

  it("opens the product in Products, alone and with its details, from its row", async () => {
    show(report());
    await choose(/^No barcode · 1/);
    fireEvent.click(screen.getByRole("button", { name: "Miku figure" }));
    expect(go).toHaveBeenCalledWith("Products", { productFilter: "id:NOCODE1" });
    expect(filtersFromShortcut("id:NOCODE1")).toMatchObject({ q: "NOCODE1", status: [] });
  });

  it("works with an older API, which sends no Google part", async () => {
    show(report({ google: undefined }));
    await group("Cannot be sold or found");
    expect(screen.queryByRole("region", { name: "Google Shopping" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rem figure" })).toBeTruthy();
  });

  it("leaves out problems a newer API adds that it has no words for", async () => {
    const r = report();
    r.problems.push(problem("somethingNew", [item()]));
    r.google!.problems.push(problem("alsoNew", [item()]));
    show(r);
    await group("Google Shopping");
    expect(document.body.textContent).not.toMatch(/somethingNew|alsoNew|undefined/);
    expect(knownProblems(r.problems).map((p) => p.key)).toEqual(["noPhoto", "zeroPrice"]);
    expect(knownProblems(undefined)).toEqual([]);
  });
});

describe("the words and files", () => {
  it("says why items are left out", () => {
    const g = { reach: 1, leftOut: 1, noPhoto: 1, noPrice: 0, neither: 0, withoutBarcode: 0, problems: [] };
    expect(leftOutText(g)).toBe("1 is left out: 1 has no photo.");
    expect(leftOutText({ ...g, leftOut: 0, noPhoto: 0 })).toBe("None is left out.");
  });

  it("keeps the CSV's columns and adds new ones at the end", () => {
    const head = "Square item id,Name,Category,Series,Units,Price,Stock value,Photos,Added in";
    const base = "ITEM1,Rem figure,Figures,Re:Zero,2,200.00,400.00,1,Square";
    expect(problemCsv(problem("noPhoto", [item()]))).toBe(`${head}\n${base}`);
    const google = Object.fromEntries(report().google!.problems.map((p) => [p.key, problemCsv(p)]));
    expect(google.badBarcode).toBe(`${head},Barcode,What is wrong\n${base},4580416940253,Last digit does not add up`);
    expect(google.valuableThin).toBe(`${head},Too little of,Description characters\n${base},photos and description,66`);
    expect(google.conditionGuess).toBe(`${head},Google is told,Because it says,To set\n${base},Open box,open box,Box condition`);
  });
});

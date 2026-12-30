import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { Ctx } from "./Screens";
import { SeriesNamesScreen } from "./SeriesNames";
import { aliasLines, aliasProblem, publicJapaneseName, type SeriesOption } from "./seriesList";

vi.mock("../../lib/api", () => ({ api: vi.fn() }));

const frieren: SeriesOption = { id: "s-1", name: "Frieren", aliases: ["Sousou no Frieren", "葬送のフリーレン"], productCount: 3 };
const rezero: SeriesOption = { id: "s-2", name: "Re:Zero", aliases: ["リゼロ"], productCount: 1 };
let stored: SeriesOption[];

/** What was saved, as [address, body]. */
const saves = () =>
  vi
    .mocked(api)
    .mock.calls.filter(([, init]) => init?.method === "PUT")
    .map(([path, init]) => [path, JSON.parse(String(init?.body))]);
const names = (series: string) => screen.getByLabelText(`Other names of ${series}`) as HTMLTextAreaElement;
const flash = vi.fn();

const edit = async (series: string) => {
  render(<SeriesNamesScreen ctx={{ flash } as unknown as Ctx} />);
  fireEvent.click(await screen.findByRole("button", { name: `Edit the names of ${series}` }));
};
const saveNames = (series: string, text: string) => {
  fireEvent.change(names(series), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
};

beforeEach(() => {
  stored = [frieren, rezero];
  flash.mockReset();
  vi.mocked(api).mockReset();
  vi.mocked(api).mockImplementation((async (_path: string, init?: RequestInit) =>
    init?.method ? { success: true } : { success: true, series: stored }) as typeof api);
});
afterEach(cleanup);

describe("Admin > Series", () => {
  it("lists each series with its product count and names, and marks the public one", async () => {
    render(<SeriesNamesScreen ctx={{ flash } as unknown as Ctx} />);
    expect(await screen.findByText("3 products")).toBeTruthy();
    expect(screen.getByText("1 product")).toBeTruthy();
    expect(screen.getByText("葬送のフリーレン").textContent).toBe("葬送のフリーレン · public");
    expect(screen.getByText("Sousou no Frieren").textContent).toBe("Sousou no Frieren");
  });

  it("finds a series by an alternate name", async () => {
    render(<SeriesNamesScreen ctx={{ flash } as unknown as Ctx} />);
    await screen.findByText("Frieren");
    fireEvent.change(screen.getByLabelText("Find a series by any of its names"), { target: { value: "リゼロ" } });
    expect(screen.queryByText("Frieren")).toBeNull();
    expect(screen.getByText("Re:Zero")).toBeTruthy();
  });

  it("keeps unsaved names on screen while staff search for another series", async () => {
    await edit("Frieren");
    fireEvent.change(names("Frieren"), { target: { value: "フリーレン" } });
    const find = screen.getByLabelText("Find a series by any of its names");
    fireEvent.change(find, { target: { value: "リゼロ" } });
    expect(names("Frieren").value).toBe("フリーレン");
    expect(screen.getByText("Re:Zero")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Frieren")).toBeNull();
    fireEvent.change(find, { target: { value: "" } });
    expect(screen.getByText("Frieren")).toBeTruthy();
  });

  it("saves the existing names with the new one, in order, and never sends the series' own name", async () => {
    await edit("Frieren");
    expect(names("Frieren").value).toBe("Sousou no Frieren\n葬送のフリーレン");
    saveNames("Frieren", `${names("Frieren").value}\n フリーレン \n\nフリーレン`);
    await waitFor(() => expect(flash).toHaveBeenCalledWith("Names of Frieren saved"));
    expect(saves()).toEqual([["/admin/series/s-1", { aliases: ["Sousou no Frieren", "葬送のフリーレン", "フリーレン"] }]]);
    expect(await screen.findByText("フリーレン")).toBeTruthy();
  });

  it("says which name becomes public as the order changes", async () => {
    await edit("Frieren");
    expect(screen.getByText("Shoppers and Google see: 葬送のフリーレン")).toBeTruthy();
    fireEvent.change(names("Frieren"), { target: { value: "フリーレン\n葬送のフリーレン" } });
    expect(screen.getByText("Shoppers and Google see: フリーレン")).toBeTruthy();
    fireEvent.change(names("Frieren"), { target: { value: "Sousou no Frieren" } });
    expect(screen.getByText("No Japanese title will be added to the series' page.")).toBeTruthy();
  });

  it("refuses a name that another series has, however it is spelled", async () => {
    await edit("Frieren");
    saveNames("Frieren", "re zero");
    expect((await screen.findByRole("alert")).textContent).toBe("“re zero” is already a name of the series “Re:Zero”.");
    expect(saves()).toEqual([]);
    expect(names("Frieren").value).toBe("re zero");
  });

  it("does not overwrite names that were changed somewhere else, until staff save again", async () => {
    await edit("Re:Zero");
    stored = [frieren, { ...rezero, aliases: ["リゼロ", "ReZero kara"] }];
    saveNames("Re:Zero", "リゼロ\nRZ");
    expect((await screen.findByRole("alert")).textContent).toContain("They are now: リゼロ, ReZero kara.");
    expect(saves()).toEqual([]);
    saveNames("Re:Zero", "リゼロ\nReZero kara\nRZ");
    await waitFor(() => expect(saves()).toEqual([["/admin/series/s-2", { aliases: ["リゼロ", "ReZero kara", "RZ"] }]]));
  });

  it("says so when the list can't be read, instead of showing no series", async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error("Server unavailable"));
    render(<SeriesNamesScreen ctx={{ flash } as unknown as Ctx} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Server unavailable");
    expect(screen.queryByText("No series here")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Frieren")).toBeTruthy();
  });
});

describe("the rules for alternate names", () => {
  it("keeps a comma inside a title", () => {
    expect(aliasLines("Oh, My Goddess\nああっ女神さまっ")).toEqual(["Oh, My Goddess", "ああっ女神さまっ"]);
  });

  it("allows 20 names of 120 characters, and no more", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `name ${i}`);
    expect(aliasProblem(twenty, "s-1", [frieren, rezero])).toBeNull();
    expect(aliasProblem([...twenty, "one more"], "s-1", [frieren, rezero])).toContain("20 alternate names at most");
    expect(aliasProblem(["a".repeat(120)], "s-1", [frieren, rezero])).toBeNull();
    expect(aliasProblem(["a".repeat(121)], "s-1", [frieren, rezero])).toContain("120 characters at most");
  });

  it("lets a series keep its own names", () => {
    expect(aliasProblem(["リゼロ", "Re Zero"], "s-2", [frieren, rezero])).toBeNull();
  });

  it("makes no name public when the series' own name already has it", () => {
    expect(publicJapaneseName("Uma Musume (ウマ娘)", ["ウマ娘"])).toBeNull();
    expect(publicJapaneseName("Jujutsu Kaisen", ["JJK", "呪術廻戦"])).toBe("呪術廻戦");
  });
});

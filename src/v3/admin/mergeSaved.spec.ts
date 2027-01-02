import { describe, expect, it } from "vitest";
import { mergeSaved } from "./mergeSaved";

describe("mergeSaved", () => {
  const before = { price: "8.99", days: "2", blocks: [{ id: "hero", visible: true }] };

  it("keeps what was edited and takes the rest as saved", () => {
    const form = { ...before, price: "9.50" };
    const saved = { price: "8.99", days: "4", blocks: [{ id: "hero", visible: false }] };
    expect(mergeSaved(form, before, saved)).toEqual({ ...saved, price: "9.50" });
  });

  it("compares lists and objects by what they hold", () => {
    const form = { ...before, blocks: [{ id: "hero", visible: false }] };
    expect(mergeSaved(form, before, { ...before, days: "4" })).toEqual({ ...form, days: "4" });
    const untouched = { ...before, blocks: [{ id: "hero", visible: true }] };
    expect(mergeSaved(untouched, before, { ...before, blocks: [] }).blocks).toEqual([]);
  });

  it("keeps the saved order of the fields, so an untouched form reads as unchanged", () => {
    const saved = { days: "2", blocks: before.blocks, price: "8.99" };
    expect(JSON.stringify(mergeSaved(before, before, saved))).toBe(JSON.stringify(saved));
  });
});

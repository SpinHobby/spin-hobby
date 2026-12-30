import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HeroSlide } from "../types";
import { SlideRow } from "./Screens";

const AD: HeroSlide = { id: "ad-1", headline: "Sale", subheading: null, image_url: null, link_url: null, is_visible: true, sort_order: 0 };
/** Types a link in the ad's field and leaves it; returns what was saved. */
const leave = (link: string, saved: string | null = null) => {
  const onSave = vi.fn();
  render(
    <SlideRow
      s={{ ...AD, link_url: saved }}
      first
      last
      events={[]}
      products={[]}
      onFaces={vi.fn()}
      onMove={vi.fn()}
      onSave={onSave}
      onRemove={vi.fn()}
    />,
  );
  const field = screen.getByLabelText("Where the ad goes when clicked");
  fireEvent.change(field, { target: { value: link } });
  fireEvent.blur(field);
  return onSave.mock.calls.map(([patch]) => patch);
};

afterEach(cleanup);

describe("a banner ad's link", () => {
  it.each(["not a link", "www.spinhobby.com/sale", "//example.com", "http://example.com"])("does not save %j, and says why", (link) => {
    expect(leave(link)).toEqual([]);
    expect(screen.getByRole("alert").textContent).toContain("Link not saved");
    fireEvent.change(screen.getByLabelText("Where the ad goes when clicked"), { target: { value: "/figures" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["/shop?series=Re:Zero", "/shop?series=Re:Zero"],
    [" /shop?series=My Hero ", "/shop?series=My%20Hero"],
    ["https://example.com/a", "https://example.com/a"],
  ])("saves %j", (link, saved) => {
    expect(leave(link)).toEqual([{ link_url: saved }]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("can be cleared, and leaves a link that was not changed alone", () => {
    expect(leave("", "/sale")).toEqual([{ link_url: null }]);
    cleanup();
    expect(leave("old link", "old link")).toEqual([]);
  });
});

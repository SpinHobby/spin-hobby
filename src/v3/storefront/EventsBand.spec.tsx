import type { ComponentProps } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "../../lib/api";
import { EventsBand } from "./EventsBand";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const next = { name: "Spring Con", city: "Calgary, AB", start: "2027-04-03", end: "2027-04-04", link: "https://example.com" };
const photo = (id: string, caption: string | null, eventName: string | null) => ({ id, imageUrl: `/${id}.webp`, caption, eventName });

/** Draws the band once the booth photos have been answered. */
async function show(answer: Promise<unknown>, props: Partial<ComponentProps<typeof EventsBand>> = {}) {
  vi.spyOn(api, "api").mockReturnValue(answer as never);
  const client = new QueryClient();
  const { container } = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <EventsBand past={17} when="in 2026" {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(client.getQueryState(["booth-photos"])?.status).toBe("success"));
  return container;
}

describe("the events band", () => {
  it("says how many events the shop has been at and when, and names no next one", async () => {
    const container = await show(Promise.resolve({ photos: [] }));
    expect(screen.getByRole("heading").textContent).toBe("Seen at 17 conventions in 2026");
    expect(container.textContent).toContain("next dates are announced");
    expect(screen.queryByText("Next event")).toBeNull();
  });

  it("names the next event with its date and city", async () => {
    const container = await show(Promise.resolve({ photos: [] }), { past: 1, next });
    expect(screen.getByRole("heading").textContent).toBe("Seen at 1 convention in 2026");
    expect(screen.getByText("Spring Con")).toBeTruthy();
    expect(screen.getByText("April 3–4, 2027 · Calgary, AB")).toBeTruthy();
    expect(container.textContent).not.toContain("next dates are announced");
  });

  it("claims no past events when there are none", async () => {
    await show(Promise.resolve({ photos: [] }), { past: 0, when: "" });
    expect(screen.getByRole("heading").textContent).toBe("Meet us at the con");
  });

  it("shows the booth photos, each in words, loaded as they come near", async () => {
    await show(
      Promise.resolve({
        photos: [photo("a", "Our table in the main hall", "Otafest"), photo("b", null, "Otafest"), photo("c", null, null)],
      }),
    );
    const photos = (await screen.findAllByRole("img")) as HTMLImageElement[];
    expect(photos.map((img) => img.alt)).toEqual(["Our table in the main hall", "Our booth at Otafest", "Our booth"]);
    expect(photos.every((img) => img.getAttribute("loading") === "lazy")).toBe(true);
  });

  it.each([
    ["there are none", () => Promise.resolve({ photos: [] })],
    ["the request fails", () => Promise.reject(new Error("down"))],
  ])("has no photo row when %s", async (_, answer) => {
    await show(answer());
    expect(screen.queryByRole("region", { name: "Booth photos" })).toBeNull();
  });

  it("is where a link to #events lands", async () => {
    const container = await show(Promise.resolve({ photos: [] }));
    expect(container.querySelector("section#events")).toBeTruthy();
  });
});
